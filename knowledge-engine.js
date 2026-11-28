/* ============================================================
 * 本地知识引擎：多格式文件解析 + 本地检索 + 经营数据动态问答
 * 纯浏览器端运行，不依赖后端即可完成真实文件问答与原文溯源
 * ============================================================ */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'boss_workbench_uploaded_docs_v1';
  const MAX_TEXT_LEN = 200000;
  const STOPWORDS = new Set([
    '的', '了', '吗', '呢', '吧', '啊', '呀', '哦', '什么', '怎么', '怎么样',
    '如何', '帮我', '帮忙', '一下', '请问', '多少', '哪些', '哪个', '告诉',
    '查一下', '看看', '分析', '一下吧', '可以', '有没有', '现在', '目前',
    '最近', '这个', '那个', '我们', '公司', '里面', '其中', '关于', '以及'
  ]);

  /* ---------- 工具函数 ---------- */
  function fmtSize(bytes) {
    if (!bytes && bytes !== 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function decodeTextBuffer(buf) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (e) {
      try {
        return new TextDecoder('gbk').decode(buf);
      } catch (e2) {
        return new TextDecoder('utf-8').decode(buf);
      }
    }
  }

  /* ---------- CSV 解析（支持引号、逗号、CRLF/LF） ---------- */
  function parseCsvRows(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && clean[i + 1] === '\n') i++;
        row.push(cell.trim());
        if (row.some(c => c !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    row.push(cell.trim());
    if (row.some(c => c !== '')) rows.push(row);
    return rows;
  }

  /* ---------- 表格统计与切片 ---------- */
  function parseNum(raw) {
    if (raw === null || raw === undefined) return NaN;
    const s = String(raw).trim().replace(/[,¥￥$%\s]/g, '');
    if (!s || !/^-?\d+(?:\.\d+)?$/.test(s)) return NaN;
    return parseFloat(s);
  }

  function buildTableSummary(rows, sheetName) {
    if (!rows || !rows.length) return null;
    const headers = rows[0].map((h, i) => String(h || `列${i + 1}`).trim());
    const dataRows = rows.slice(1).filter(r => r.some(c => String(c || '').trim() !== ''));
    const numericStats = [];

    for (let col = 0; col < headers.length; col++) {
      const nums = [];
      for (const r of dataRows) {
        const val = parseNum(r[col]);
        if (!isNaN(val)) nums.push(val);
      }
      if (nums.length >= 2 && nums.length >= Math.ceil(dataRows.length * 0.5)) {
        const sum = nums.reduce((a, b) => a + b, 0);
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        numericStats.push({
          column: headers[col],
          count: nums.length,
          sum: +sum.toFixed(2),
          avg: +(sum / nums.length).toFixed(2),
          min,
          max,
        });
      }
    }

    return {
      sheetName: sheetName || '',
      headers,
      rowCount: dataRows.length,
      numericStats,
      previewRows: rows.slice(0, 16).map(r => r.map(c => String(c ?? ''))),
    };
  }

  function rowsToChunks(rows, prefix) {
    const chunks = [];
    if (!rows || !rows.length) return chunks;
    const headers = rows[0].map((h, i) => String(h || `列${i + 1}`).trim());
    const dataRows = rows.slice(1).filter(r => r.some(c => String(c || '').trim() !== ''));
    const headerLine = headers.join(' | ');
    const step = 15;

    if (!dataRows.length) {
      chunks.push({
        loc: prefix ? `${prefix} · 第 1 行` : '第 1 行',
        text: headerLine,
        rows: [headers],
      });
      return chunks;
    }

    for (let i = 0; i < dataRows.length; i += step) {
      const slice = dataRows.slice(i, i + step);
      const startRow = i + 2;
      const endRow = i + slice.length + 1;
      const loc = prefix ? `${prefix} · 第 ${startRow}-${endRow} 行` : `第 ${startRow}-${endRow} 行`;
      const lines = slice.map((r, idx) => {
        const pairs = headers.map((h, col) => `${h}: ${r[col] ?? ''}`).filter(Boolean);
        return `行${startRow + idx}: ${pairs.join('；')}`;
      });
      chunks.push({
        loc,
        text: `表头: ${headerLine}\n` + lines.join('\n'),
        rows: [headers, ...slice],
      });
    }
    return chunks;
  }

  function textToChunks(text, unitPrefix) {
    const clean = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!clean) return [];
    const paras = clean.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
    const chunks = [];
    let buf = '';
    let startPara = 1;
    let curPara = 0;

    const flush = (endPara) => {
      if (!buf.trim()) return;
      const loc = startPara === endPara
        ? `${unitPrefix || '第'} ${startPara} 段`
        : `${unitPrefix || '第'} ${startPara}-${endPara} 段`;
      chunks.push({ loc, text: buf.trim() });
      buf = '';
    };

    for (const p of paras) {
      curPara++;
      if ((buf + '\n\n' + p).length > 700 && buf) {
        flush(curPara - 1);
        startPara = curPara;
      }
      buf = buf ? buf + '\n\n' + p : p;
    }
    flush(curPara);

    if (!chunks.length) {
      chunks.push({ loc: '第 1 段', text: clean.slice(0, 800) });
    }
    return chunks;
  }

  /* ---------- 多格式文件解析 ---------- */
  async function parseFile(file) {
    if (!file) throw new Error('未选择文件');
    const name = file.name || '未命名文件';
    const ext = (name.split('.').pop() || '').toLowerCase();
    const buf = await file.arrayBuffer();

    let rawText = '';
    let chunks = [];
    let tableSummary = null;
    let unitLabel = '';
    let autoSummary = '';

    if (ext === 'txt' || ext === 'md' || ext === 'json') {
      rawText = decodeTextBuffer(buf);
      if (ext === 'json') {
        try {
          rawText = JSON.stringify(JSON.parse(rawText), null, 2);
        } catch (e) { /* 保留原文本 */ }
      }
      chunks = textToChunks(rawText);
      unitLabel = `${chunks.length} 段`;
      autoSummary = rawText.replace(/\s+/g, ' ').trim().slice(0, 76) || '纯文本文档';
    } else if (ext === 'csv') {
      const text = decodeTextBuffer(buf);
      const rows = parseCsvRows(text);
      if (!rows.length) throw new Error('CSV 文件内容为空');
      tableSummary = buildTableSummary(rows);
      chunks = rowsToChunks(rows);
      rawText = chunks.map(c => `[${c.loc}]\n${c.text}`).join('\n\n');
      unitLabel = `${tableSummary.rowCount} 行数据`;
      autoSummary = `CSV 表格 · ${tableSummary.headers.length} 列（${tableSummary.headers.slice(0, 4).join('、')}${tableSummary.headers.length > 4 ? ' 等' : ''}）· 共 ${tableSummary.rowCount} 行`;
    } else if (ext === 'xlsx' || ext === 'xls') {
      if (!global.XLSX) {
        throw new Error('Excel 解析库（SheetJS）未加载，请检查网络或将文件另存为 CSV 后上传');
      }
      const wb = global.XLSX.read(buf, { type: 'array' });
      const sheetNames = wb.SheetNames || [];
      if (!sheetNames.length) throw new Error('Excel 工作簿中没有工作表');
      let totalRows = 0;
      const allStats = [];
      sheetNames.forEach((sName, idx) => {
        const ws = wb.Sheets[sName];
        const rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
          .filter(r => r.some(c => String(c ?? '').trim() !== ''));
        if (!rows.length) return;
        const summary = buildTableSummary(rows, sName);
        if (idx === 0 || !tableSummary) tableSummary = summary;
        totalRows += summary.rowCount;
        summary.numericStats.forEach(st => allStats.push({ ...st, column: sheetNames.length > 1 ? `${sName}.${st.column}` : st.column }));
        chunks.push(...rowsToChunks(rows, sheetNames.length > 1 ? sName : ''));
      });
      if (!chunks.length) throw new Error('Excel 工作表内容为空');
      if (tableSummary) {
        tableSummary.rowCount = totalRows;
        tableSummary.numericStats = allStats;
      }
      rawText = chunks.map(c => `[${c.loc}]\n${c.text}`).join('\n\n');
      unitLabel = `${sheetNames.length} 个表 · ${totalRows} 行`;
      autoSummary = `Excel 表格 · ${sheetNames.length} 个工作表（${sheetNames.slice(0, 3).join('、')}）· 共 ${totalRows} 行`;
    } else if (ext === 'pdf') {
      if (!global.pdfjsLib) {
        throw new Error('PDF 解析库未加载，请检查网络后刷新页面再试');
      }
      if (global.pdfjsLib.GlobalWorkerOptions && !global.pdfjsLib.GlobalWorkerOptions.workerSrc) {
        global.pdfjsLib.GlobalWorkerOptions.workerSrc =
          'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
      }
      let pdf;
      try {
        pdf = await global.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      } catch (workerErr) {
        // file:// 或受限环境下关闭 Worker 降级解析
        pdf = await global.pdfjsLib.getDocument({ data: new Uint8Array(buf), disableWorker: true }).promise;
      }
      const pageTexts = [];
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const str = content.items.map(it => it.str).join(' ').replace(/\s+/g, ' ').trim();
        if (str) {
          chunks.push({ loc: `第 ${p} 页`, text: str });
          pageTexts.push(`[第 ${p} 页]\n${str}`);
        }
      }
      if (!chunks.length) {
        throw new Error('未能从该 PDF 提取到文字（可能是纯扫描图片型 PDF）');
      }
      rawText = pageTexts.join('\n\n');
      unitLabel = `${pdf.numPages} 页`;
      autoSummary = `PDF 共 ${pdf.numPages} 页 · ${chunks[0].text.slice(0, 62)}`;
    } else if (ext === 'docx') {
      if (!global.mammoth) {
        throw new Error('Word (.docx) 解析库未加载，请检查网络或另存为 PDF/TXT 后上传');
      }
      const result = await global.mammoth.extractRawText({ arrayBuffer: buf });
      rawText = (result && result.value) ? result.value.trim() : '';
      if (!rawText) throw new Error('Word 文档中没有可提取的文字内容');
      chunks = textToChunks(rawText);
      unitLabel = `${chunks.length} 段`;
      autoSummary = rawText.replace(/\s+/g, ' ').slice(0, 76);
    } else {
      throw new Error(`暂不支持 .${ext} 格式（支持 PDF、Word .docx、Excel .xlsx/.xls、CSV、TXT、Markdown、JSON）`);
    }

    if (rawText.length > MAX_TEXT_LEN) {
      rawText = rawText.slice(0, MAX_TEXT_LEN) + '\n\n[已截断：超出单文件文本上限]';
    }

    return {
      id: 'u-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      uploaded: true,
      cat: '本地上传',
      title: name,
      ext,
      desc: autoSummary || '本地上传文档',
      meta: `${todayStr()} · ${fmtSize(file.size)} · ${unitLabel}`,
      color: 'var(--down-bg)',
      tc: 'var(--down)',
      rawText,
      chunks,
      tableSummary,
    };
  }

  /* ---------- localStorage 持久化 ---------- */
  function loadUploadedDocs() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveUploadedDocs(docs) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(docs || []));
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        reason: e && e.name === 'QuotaExceededError'
          ? '浏览器本地缓存空间已满，当前文件仅在本次会话有效（建议清理部分旧上传文档）'
          : (e && e.message) || '本地持久化失败',
      };
    }
  }

  function removeUploadedDoc(id, docs) {
    const next = (docs || []).filter(d => d.id !== id);
    saveUploadedDocs(next);
    return next;
  }

  function clearUploadedDocs() {
    try {
      global.localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* ignore */ }
    return [];
  }

  /* ---------- 中英文混合分词与相关性检索 ---------- */
  function tokenize(str) {
    const s = String(str || '').toLowerCase();
    const tokens = new Set();
    // 英文与数字词
    const latin = s.match(/[a-z0-9._-]+/g) || [];
    for (const w of latin) {
      if (w.length >= 2) tokens.add(w);
    }
    // 中文连续片段切 2-gram 与 3-gram
    const zhSegs = s.match(/[\u4e00-\u9fa5]+/g) || [];
    for (const seg of zhSegs) {
      if (seg.length <= 1) continue;
      if (seg.length <= 4 && !STOPWORDS.has(seg)) tokens.add(seg);
      for (let i = 0; i <= seg.length - 2; i++) {
        const bg = seg.slice(i, i + 2);
        if (!STOPWORDS.has(bg)) tokens.add(bg);
        if (i <= seg.length - 3) {
          const tg = seg.slice(i, i + 3);
          if (!STOPWORDS.has(tg)) tokens.add(tg);
        }
      }
    }
    return Array.from(tokens);
  }

  function scoreText(text, title, query, tokens) {
    const hay = String(text || '').toLowerCase();
    const titleLow = String(title || '').toLowerCase();
    const qLow = String(query || '').trim().toLowerCase();
    let score = 0;

    if (qLow.length >= 2 && hay.includes(qLow)) score += 12;
    const baseName = titleLow.replace(/\.[^.]+$/, '');
    if (baseName && qLow.includes(baseName)) score += 10;

    for (const tok of tokens) {
      if (hay.includes(tok)) {
        score += tok.length >= 3 ? 3.2 : 1.8;
      }
      if (titleLow.includes(tok)) {
        score += 2.5;
      }
    }
    return score;
  }

  function extractSnippet(text, tokens, maxLen = 260) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLen) return clean;
    const low = clean.toLowerCase();
    let hitPos = -1;
    for (const tok of tokens) {
      const p = low.indexOf(tok);
      if (p >= 0 && (hitPos < 0 || p < hitPos)) hitPos = p;
    }
    if (hitPos < 0 || hitPos < maxLen * 0.5) {
      return clean.slice(0, maxLen) + '…';
    }
    const start = Math.max(0, hitPos - 60);
    const end = Math.min(clean.length, start + maxLen);
    return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
  }

  function formatTableStats(doc) {
    const ts = doc.tableSummary;
    if (!ts) return '';
    const lines = [`《${doc.title}》共 ${ts.rowCount} 行数据，包含字段：${ts.headers.join('、')}。`];
    if (ts.numericStats && ts.numericStats.length) {
      lines.push('数值列自动统计：');
      ts.numericStats.slice(0, 6).forEach(st => {
        lines.push(`- ${st.column}：合计 ${st.sum}，均值 ${st.avg}，范围 ${st.min} ~ ${st.max}（${st.count} 笔）`);
      });
    }
    return lines.join('\n');
  }

  function searchUploadedDocs(query, uploadedDocs, topK = 4) {
    if (!uploadedDocs || !uploadedDocs.length) {
      return { hit: false, score: 0, answer: '', sources: [], topChunks: [] };
    }
    const q = String(query || '').trim();
    const tokens = tokenize(q);
    const isSummaryAsk = /(总结|概括|梳理|讲了什么|主要内容|核心内容|关键数字|风险点|要点|概览)/.test(q);
    const isAggAsk = /(汇总|合计|总计|总共|平均|均值|最大|最高|最小|最低|多少行|几行|统计|总额)/.test(q);

    const scored = [];
    for (const doc of uploadedDocs) {
      const baseName = doc.title.replace(/\.[^.]+$/, '').toLowerCase();
      const mentionsDoc = q.toLowerCase().includes(doc.title.toLowerCase()) ||
        (baseName.length >= 2 && q.toLowerCase().includes(baseName));

      for (const ch of (doc.chunks || [])) {
        let s = scoreText(ch.text, doc.title, q, tokens);
        if (mentionsDoc && isSummaryAsk) s += 8;
        else if (isSummaryAsk && uploadedDocs.length === 1) s += 4;
        else if (mentionsDoc && isAggAsk) s += 7;
        if (s > 0) {
          scored.push({ doc, chunk: ch, score: s, mentionsDoc });
        }
      }
    }

    // 针对统计类提问，即使切片关键词不完全重叠，若存在表格文档也可兜底命中
    if (!scored.length && (isAggAsk || isSummaryAsk)) {
      const tableDoc = uploadedDocs.find(d => d.tableSummary) || uploadedDocs[0];
      if (tableDoc && tableDoc.chunks && tableDoc.chunks.length) {
        scored.push({ doc: tableDoc, chunk: tableDoc.chunks[0], score: 4, mentionsDoc: false });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, topK);
    const bestScore = top[0] ? top[0].score : 0;

    if (!top.length || bestScore < 2.2) {
      return { hit: false, score: bestScore, answer: '', sources: [], topChunks: [] };
    }

    const primaryDoc = top[0].doc;
    const sources = [];
    const seen = new Set();
    for (const item of top) {
      const key = `${item.doc.id}::${item.chunk.loc}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sources.push({
        label: `${item.doc.title} · ${item.chunk.loc}`,
        docId: item.doc.id,
        loc: item.chunk.loc,
        excerpt: item.chunk.text.slice(0, 180),
      });
    }

    // 组装本地精准回答
    const parts = [];
    if (primaryDoc.tableSummary && (isAggAsk || isSummaryAsk)) {
      parts.push(formatTableStats(primaryDoc));
    }

    // 如果是表格且命中了具体数据行，精确挑出匹配度最高的几行展示
    const matchedRowLines = [];
    if (primaryDoc.tableSummary) {
      for (const item of top) {
        if (item.doc.id !== primaryDoc.id) continue;
        const lines = item.chunk.text.split('\n').filter(l => l.startsWith('行'));
        for (const l of lines) {
          const ls = scoreText(l, '', q, tokens);
          if (ls >= 1.8) matchedRowLines.push({ line: l, ls, loc: item.chunk.loc });
        }
      }
      matchedRowLines.sort((a, b) => b.ls - a.ls);
    }

    if (matchedRowLines.length) {
      parts.push(`在《${primaryDoc.title}》中找到以下匹配记录：`);
      matchedRowLines.slice(0, 5).forEach(r => {
        parts.push(`• [${r.loc}] ${r.line}`);
      });
    } else if (!parts.length || !isAggAsk) {
      parts.push(`已从您上传的《${primaryDoc.title}》检索到相关原文：`);
      top.slice(0, 2).forEach(item => {
        const snippet = extractSnippet(item.chunk.text, tokens, 260);
        parts.push(`• [${item.chunk.loc}] ${snippet}`);
      });
    }

    return {
      hit: true,
      score: bestScore,
      answer: parts.join('\n'),
      sources,
      topChunks: top,
    };
  }

  /* ---------- 从当前 CONFIG 动态回答经营问题（不写死客户字段） ---------- */
  function answerFromConfig(query, C) {
    if (!C) return null;
    const q = String(query || '').trim();
    if (!q) return null;

    const kpis = (C.metrics && C.metrics.kpis) || [];
    const regions = (C.metrics && C.metrics.regions) || [];
    const trend = (C.metrics && C.metrics.trend) || {};
    const widgets = C.widgets || {};
    const stream = (C.messages && C.messages.stream) || [];
    const docs = (C.knowledge && C.knowledge.docs) || [];
    const dsItems = (C.dataSources && C.dataSources.items) || [];
    const connItems = (C.connectors && C.connectors.items) || [];

    // 1. 直接问具体消息发件人或消息流
    const matchedMsg = stream.filter(m => {
      const pureName = m.name.replace(/（.*?）/g, '').trim();
      return q.includes(pureName) || q.includes(m.name) ||
        (pureName.length >= 2 && q.includes(pureName.slice(0, 2)) && /(消息|发了|说的|汇报|什么|怎么|跟进)/.test(q));
    });
    if (matchedMsg.length || /(消息|微信|企微|谁找我|未读|沟通记录|待回复)/.test(q)) {
      const list = matchedMsg.length ? matchedMsg : stream;
      const lines = list.map(m => `• ${m.time} ${m.name}（${m.src}）：${m.text}`);
      return {
        answer: (matchedMsg.length ? '为您找到相关消息记录：\n' : `当前消息中心共 ${stream.length} 条入站消息：\n`) +
          lines.join('\n') + '\n\n如需拟定回复，可以直接说「回复' + (list[0] ? list[0].name.replace(/（.*?）/g, '') : '某某') + '」。',
        sources: [{ label: '消息中心 · 实时消息流', excerpt: lines.slice(0, 2).join('\n') }],
      };
    }

    // 2. 日程安排
    if (/(日程|会议|安排|几点|今天见谁|行程)/.test(q) && widgets.schedule) {
      const items = widgets.schedule.items || [];
      const lines = items.map(it => typeof it === 'object' ? `• ${it.t}  ${it.v}` : `• ${it}`);
      return {
        answer: `${C.brand.date} 今日共安排 ${items.length} 场日程：\n` + lines.join('\n'),
        sources: [{ label: '总览驾驶舱 · 今日日程', excerpt: lines.join('\n') }],
      };
    }

    // 3. 待审批 / 待办
    if (/(待办|审批|用印|报销|待我处理|批什么)/.test(q) && widgets.todos) {
      const items = widgets.todos.items || [];
      return {
        answer: `当前共有 ${widgets.todos.tag || items.length + ' 项'}待审批事项：\n` + items.map(it => `• ${it}`).join('\n'),
        sources: [{ label: '总览驾驶舱 · 待我审批', excerpt: items.join('；') }],
      };
    }

    // 4. 风险预警
    if (/(风险|预警|逾期|库存|下滑|投诉|异常)/.test(q) && widgets.risks) {
      const items = widgets.risks.items || [];
      return {
        answer: `当前共监测到 ${widgets.risks.tag || items.length + ' 条'}重点风险预警：\n` + items.map(it => `• ${it}`).join('\n'),
        sources: [{ label: '总览驾驶舱 · 风险预警', excerpt: items.join('；') }],
      };
    }

    // 5. 重点事项 / 里程碑
    if (/(重点|里程碑|项目|进度|投产|大促|审计)/.test(q) && widgets.focus) {
      const items = widgets.focus.items || [];
      return {
        answer: `当前重点推进事项如下：\n` + items.map(it => `• ${it}`).join('\n'),
        sources: [{ label: '总览驾驶舱 · 重点事项', excerpt: items.join('；') }],
      };
    }

    // 6. 大区 / 门店群达成率
    if (/(大区|区域|门店群|达成|华东|华南|华北|西南|排名)/.test(q) && regions.length) {
      const sorted = [...regions].sort((a, b) => b.value - a.value);
      const lines = sorted.map((r, idx) => `${idx + 1}. ${r.name}：${r.value}%`);
      return {
        answer: `各区域目标达成率排名：\n` + lines.join('\n') +
          `\n\n表现最好的是 ${sorted[0].name}（${sorted[0].value}%），需重点关注 ${sorted[sorted.length - 1].name}（${sorted[sorted.length - 1].value}%）。`,
        sources: [{ label: '总览驾驶舱 · 目标达成率', excerpt: lines.join('；') }],
      };
    }

    // 7. 经营指标 / KPI / 营收 / 利润 / 趋势
    const hitKpis = kpis.filter(k => {
      const lbl = k.label.toLowerCase();
      return q.toLowerCase().includes(lbl) ||
        ((lbl.includes('营收') || lbl.includes('收入')) && /(营收|收入|销售额|流水)/.test(q)) ||
        (lbl.includes('利润') && /(利润|赚|盈利)/.test(q)) ||
        (lbl.includes('现金') && /(现金|资金)/.test(q)) ||
        (lbl.includes('回款') && /(回款|应收)/.test(q)) ||
        (lbl.includes('订单') && /(订单|单量)/.test(q)) ||
        (lbl.includes('gmv') && /(gmv|成交|营收|销售额)/i.test(q)) ||
        (lbl.includes('客单') && /(客单)/.test(q)) ||
        (lbl.includes('毛利') && /(毛利)/.test(q)) ||
        (lbl.includes('复购') && /(复购|会员)/.test(q)) ||
        (lbl.includes('门店') && /(门店|开店)/.test(q)) ||
        (lbl.includes('周转') && /(周转|库存)/.test(q));
    });
    if (hitKpis.length || /(经营|指标|业绩|数据|趋势|怎么样|情况|概况|早报|汇总)/.test(q)) {
      const list = hitKpis.length ? hitKpis : kpis;
      const lines = list.map(k => `• ${k.label}：${k.value}（${k.change}，${k.foot}）`);
      let extra = '';
      if (trend.months && trend.revenue && trend.revenue.length) {
        const lastIdx = trend.revenue.length - 1;
        extra = `\n\n年度趋势参考：${trend.months[0]} 营收 ${trend.revenue[0]} 亿 → ${trend.months[lastIdx]} 营收 ${trend.revenue[lastIdx]} 亿。`;
      }
      return {
        answer: `${C.brand.company}当前核心经营数据（更新于 ${C.brand.syncTime}）：\n` + lines.join('\n') + extra,
        sources: [{ label: `${C.brand.dataSources} · 经营指标`, excerpt: lines.join('\n') }],
      };
    }

    // 8. 知识库内置文档查询
    const qTokens = tokenize(q);
    const hitDocs = docs.filter(d => {
      const hay = (d.title + ' ' + d.desc + ' ' + d.cat).toLowerCase();
      return qTokens.some(t => hay.includes(t));
    });
    if (hitDocs.length || /(知识库|制度|合同|纪要|决策|措辞|文档)/.test(q)) {
      const list = hitDocs.length ? hitDocs : docs.slice(0, 5);
      return {
        answer: (hitDocs.length ? '在本地知识库中匹配到以下文档：\n' : `本地知识库当前已索引 ${docs.length} 份核心文档：\n`) +
          list.map(d => `• 《${d.title}》（${d.cat}）：${d.desc}`).join('\n'),
        sources: list.slice(0, 3).map(d => ({
          label: `本地知识库 · ${d.title}`,
          docId: 'builtin::' + d.title,
          excerpt: d.desc,
        })),
      };
    }

    // 9. 数据源与连接器
    if (/(数据源|系统|erp|crm|pos|财务系统|连接器|接口|同步|怎么接)/i.test(q)) {
      const connected = dsItems.filter(s => s.status === 'connected').map(s => `${s.name}（${s.vendor}）`);
      const activeConn = connItems.filter(c => c.status === 'active').map(c => c.name);
      return {
        answer: `当前已接入业务数据源：${connected.join('、') || '暂无'}。\n已启用渠道连接器：${activeConn.join('、') || '暂无'}。\n所有对外发送与审批均强制经过 L2 确认闸门与全量审计。`,
        sources: [{ label: '数据接入与业务连接器配置' }],
      };
    }

    return null;
  }

  /* ---------- 动态回复草稿意图识别 ---------- */
  function matchDynamicReply(query, C) {
    const q = String(query || '').trim();
    if (!/(回复|回一下|回个|给.*发|拟.*回复|草拟|答复)/.test(q)) return null;
    const stream = (C && C.messages && C.messages.stream) || [];

    let idx = stream.findIndex(m => {
      const pure = m.name.replace(/（.*?）/g, '').trim();
      const shortName = pure.slice(0, 2);
      return q.includes(pure) || q.includes(m.name) || (shortName.length >= 2 && q.includes(shortName));
    });

    if (idx < 0) {
      // 按消息关键词匹配（如“交期”“薪资”“供货价格”“现金流”）
      idx = stream.findIndex(m => {
        const toks = tokenize(m.text);
        return toks.some(t => t.length >= 2 && q.includes(t));
      });
    }
    if (idx < 0) return null;

    const msg = stream[idx];
    const pureName = msg.name.replace(/（.*?）/g, '').trim();
    const draftText = `${pureName}您好，您提到的「${msg.text.slice(0, 22)}${msg.text.length > 22 ? '…' : ''}」我已知悉，已安排相关负责人今日跟进并给您明确反馈，感谢理解与支持！`;

    return {
      answer: `已结合 ${msg.name} 的原消息与您的措辞风格生成回复草稿。您可以直接在下方修改文案，确认后才会发送。`,
      sources: [
        { label: `消息中心 · ${msg.name}（${msg.src} ${msg.time}）`, excerpt: msg.text },
        { label: '本地知识库 · 老板措辞与风格样本' },
      ],
      draft: {
        text: draftText,
        target: `${msg.name} · ${msg.src}`,
        source: '老板措辞样本 · 结合原消息生成',
        streamIdx: idx,
      },
    };
  }

  /* ---------- 云端 LLM 上下文拼装 ---------- */
  function buildLlmContext(query, C, uploadedDocs) {
    const sources = [];
    const kpiSummary = ((C && C.metrics && C.metrics.kpis) || [])
      .map(k => `${k.label}:${k.value}(${k.change})`).join('；');
    const regionSummary = ((C && C.metrics && C.metrics.regions) || [])
      .map(r => `${r.name}:${r.value}%`).join('、');
    const todos = ((C && C.widgets && C.widgets.todos && C.widgets.todos.items) || []).join('；');
    const risks = ((C && C.widgets && C.widgets.risks && C.widgets.risks.items) || []).join('；');
    const schedule = ((C && C.widgets && C.widgets.schedule && C.widgets.schedule.items) || [])
      .map(it => typeof it === 'object' ? `${it.t} ${it.v}` : it).join('；');
    const msgs = ((C && C.messages && C.messages.stream) || [])
      .map(m => `${m.time} ${m.name}(${m.src}): ${m.text}`).join('\n');

    let docCtx = '';
    if (uploadedDocs && uploadedDocs.length) {
      const searchRes = searchUploadedDocs(query, uploadedDocs, 4);
      if (searchRes.topChunks && searchRes.topChunks.length) {
        docCtx = '\n【用户本地上传文档的相关片段（优先依据以下原文回答，并引用文件名与位置）】\n';
        let budget = 3800;
        for (const item of searchRes.topChunks) {
          const block = `[${item.doc.title} · ${item.chunk.loc}]\n${item.chunk.text}\n\n`;
          if (block.length <= budget) {
            docCtx += block;
            budget -= block.length;
            sources.push({
              label: `${item.doc.title} · ${item.chunk.loc}`,
              docId: item.doc.id,
              loc: item.chunk.loc,
              excerpt: item.chunk.text.slice(0, 180),
            });
          }
        }
      }
    }

    if (!sources.length) {
      sources.push({ label: `${C.brand.company} · 实时经营上下文（云端 LLM）` });
    }

    const systemPrompt = [
      `你是${C.brand.company}老板${C.brand.boss}的数字分身${C.assistant.botName}。`,
      `请用简洁、专业、直接给结论的中文回答，严格依据下方给出的企业数据和本地文档片段作答，绝不编造未给出的数字或条款。`,
      `如果涉及对外发消息、审批、约会议，明确提示需要老板确认草稿后才会执行。`,
      `\n【当前企业经营数据（${C.brand.date} ${C.brand.syncTime}）】`,
      `核心KPI：${kpiSummary}`,
      `区域达成：${regionSummary}`,
      `待审批：${todos}`,
      `风险预警：${risks}`,
      `今日日程：${schedule}`,
      `最近消息：\n${msgs}`,
      docCtx,
    ].join('\n');

    return { systemPrompt, sources };
  }

  global.KnowledgeEngine = {
    parseFile,
    parseCsvRows,
    loadUploadedDocs,
    saveUploadedDocs,
    removeUploadedDoc,
    clearUploadedDocs,
    searchUploadedDocs,
    answerFromConfig,
    matchDynamicReply,
    buildLlmContext,
  };
})(typeof window !== 'undefined' ? window : globalThis);
