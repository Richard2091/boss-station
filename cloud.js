/* ============================================================
 * 云服务接入层（CDN SDK）
 * - 未登录：不启用云能力，页面保持演示态（内存状态）
 * - 登录后：草稿/审计落云数据库，分身问答可走云端 LLM
 * 初始化一次，auth/database/llm 共享同一个 cloud 实例。
 * ============================================================ */
(function (global) {
  'use strict';

  const cfg = global.CLOUD_CONFIG || {};
  let cloud = null;
  let ready = false;

  function init() {
    if (!global.WorkBuddyCloud || !cfg.endpoint || !cfg.publishableKey) return false;
    cloud = global.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: cfg.endpoint,
      oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
      publishableKey: cfg.publishableKey,
    });
    ready = true;
    return true;
  }

  function unwrap(res) {
    if (res && res.error) throw res.error;
    return res ? res.data : null;
  }

  /* ---------- Auth ---------- */
  async function getSession() {
    if (!ready) return null;
    const { data } = await cloud.auth.getSession();
    return data || null;
  }

  /* 发送验证码：返回可跨事件保存的 pending 凭证（文档要求保存 verificationId 等） */
  async function signInWithPhone(phone) {
    const sent = await cloud.auth.sendOtp({ phone });
    if (sent.error) throw sent.error;
    return {
      phone,
      verificationId: sent.data.verificationId,
      isExistingUser: sent.data.isExistingUser,
    };
  }

  async function verifyCode(pending, token) {
    if (!pending) throw new Error('请先获取验证码');
    const completed = await cloud.auth.verifyOtp({
      phone: pending.phone,
      verificationId: pending.verificationId,
      isExistingUser: pending.isExistingUser,
      token,
    });
    if (completed.error) throw completed.error;
    return completed.data; // { user, ... }
  }

  async function signOut() {
    const { error } = await cloud.auth.signOut();
    if (error) throw error;
  }

  /* ---------- Database：草稿 ---------- */
  async function listDrafts() {
    const rows = unwrap(await cloud.database
      .from('drafts').select('*')
      .eq('status', 'pending')
      .order('created_at', { ascending: false }));
    return rows || [];
  }

  async function addDraft(draft, session) {
    const rows = unwrap(await cloud.database
      .from('drafts')
      .insert({
        text: draft.text,
        target: draft.target,
        source: draft.source || null,
        status: 'pending',
        message_idx: draft.streamIdx == null ? null : draft.streamIdx,
        owner_name: (session && session.user && session.user.name) || null,
      })
      .select());
    return rows && rows[0];
  }

  async function updateDraftStatus(id, status, editedText) {
    const payload = { status, decided_at: new Date().toISOString() };
    if (typeof editedText === 'string' && editedText.trim()) {
      payload.text = editedText.trim();
    }
    const rows = unwrap(await cloud.database
      .from('drafts').update(payload)
      .eq('id', id).select());
    return rows && rows[0];
  }

  /* ---------- Database：审计 ---------- */
  async function addAudit(action, detail, session) {
    const rows = unwrap(await cloud.database
      .from('audit_logs')
      .insert({
        action,
        detail: detail || null,
        owner_name: (session && session.user && session.user.name) || null,
      })
      .select());
    return rows && rows[0];
  }

  async function listAudit() {
    const rows = unwrap(await cloud.database
      .from('audit_logs').select('*')
      .order('created_at', { ascending: false }));
    return rows || [];
  }

  /* ---------- LLM：真问答 ---------- */
  async function listModels() {
    const models = await cloud.llm.models.list();
    return (models || []).filter(m => m.disabled !== true);
  }

  async function chat(modelId, systemPrompt, question) {
    let answer = '';
    for await (const chunk of cloud.llm.chat.completions.create({
      model: modelId,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: question },
      ],
      stream: true,
    })) {
      const delta = chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
      if (delta && delta.content) answer += delta.content;
    }
    return answer;
  }

  global.CloudBridge = {
    init, ready: () => ready,
    getSession, signInWithPhone, verifyCode, signOut,
    listDrafts, addDraft, updateDraftStatus,
    addAudit, listAudit,
    listModels, chat,
  };
})(window);
