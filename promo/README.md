# 产品宣传片 · 老板智能工作台（v3 · 浅色）

约 2 分 31 秒、1920×1080、浅色主题的产品宣传 + 功能演示片。制作方法参考
[video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) 的镜头语法与审美准则，
渲染管线沿用本目录的确定性 HTML 时间轴（未引入 Remotion）。

## 做法要点

- **真实产品画面**：功能演示全部来自真实前端（`index.html`）。`capture.mjs` 在虚拟时钟下驱动页面
  （page.clock 接管并**暂停** JS 定时器，只随逐帧推进前进；CSS 动画经 Web Animations API 同步步进），
  按录课规范以 125% 缩放（视口 1536×864）逐帧采集为 2880×1620 片段，字在成片里够大，同一脚本每次采集结果完全一致。
  采集时把分身的逐字输出放慢到约 18 字/秒、编排步骤放慢约 2.5 倍，观众能跟着读（只影响采集，不改产品代码）。采集时拦截一切外网与本地后端请求，画面只含 `config.js` 的虚构演示数据。
- **视觉语言取自产品**：配色、字体、圆角、点阵纹理全部来自产品浅色主题 tokens（`styles.css :root`）。
- **不做成 PPT**：没有整屏字卡与静态文字页。按前后镜头关系逐个接缝选转场（`SEAMS`）：标志推入驾驶舱、
  横移、同页溶接、上移、纵深推拉、翻转、后退收场，统一用柔和缓动、重叠 1.2 秒；功能标题在窗口缩小的移镜中以大字出现，
  随即降级为左上角标签（窗口不缩小的转场只出角标）。镜头和焦点框可直接引用录制时记下的真实元素坐标。
  演示镜内相机按真人操作节奏推近，光标领先相机到位，点击有涟漪，每镜最多一次高亮框。
- **字幕**：口语化旁白（关键词主色高亮），52px 居中电影式字幕 + 底部柔光托底，同位交叉溶解，不随移镜晃动。
- **WorkBuddy 主入口（本机实录）**：`wb-record.mjs` 通过 CDP 在后台操作本机 WorkBuddy（不动鼠标、不抢焦点，窗口被遮挡也能录）：
  真人速度输入提问 → WorkBuddy 真实调用 boss-workbench MCP 列出待拍板事项与待确认草稿 → 一句「确认发送」真实调用 confirm_draft，
  后端草稿与审计随之更新。`wb-edit.mjs` 把等待时间加速（片中标注倍速），关键画面保持原速。录制时只在页面上做出镜隐私处理：
  头像模糊、旧任务隐藏、账号名显示为片中称呼。之后镜头沿 MCP 连线移到网页工作台看同步，拉远点明 Codex · DSH 等客户端同样可接入。
- **声音**：音乐以钢琴为主（约 2.4 秒一个音），只垫一层极轻的高位 pad，去掉低音铺底与心跳，母带 ~150Hz 高通，
  整轨按平均响度约 -31 dBFS 定增益，避免嗡鸣和吵；
  转场只有一缕气流声；全片只有品牌揭幕与片尾字标两处 impact（riser → impact → sparkle）；点击、打字、快捷键配拟音。
  所有钉点从 `timeline.js` 与 `clips/marks.json` 推导，改镜头时长后重跑即自动对齐。

## 分镜

| 镜头 | 内容 |
|---|---|
| 冷开场 / 信息洪流 / 品牌揭幕 | 一条线、一句话 → 28 张消息卡从景深涌来并坍缩为奇点 → 冲击波中标志描线成形 → 移镜进入产品 |
| 01 经营驾驶舱 | 真实驾驶舱：AI 数据中枢特写 → KPI 滚动 → AI 晨报 |
| 02 数字分身 | 真人速度输入提问 → 编排四步 → 逐字回答 → 来源标注高亮 |
| 03 L2 确认闭环 | 一键生成华信续约回复草稿 → 光标确认发送 → 消息中心 + 审计留痕连锁 |
| 04 Cole 主动过滤 | 模拟实时微信流 → 闲聊滤除 → 三条主动关注卡附判断与建议回复 |
| 05 WorkBuddy 主入口 | 本机 WorkBuddy 实录：提问 → 调用 boss-workbench MCP → 确认发送 → 工作台消息流与审计同步 → Codex · DSH 等客户端 |
| 06 命令面板 | Ctrl K 直达知识库并检索 |
| 07 行业秒切 | 一键切换零售行业模板 |
| 片尾合影 | 各功能代表元素飞入围住字标 |

## 文件

| 文件 | 作用 |
|---|---|
| `film.html` | 宣传片本体（时间轴、镜头、演示镜相机/光标/字幕表 `DEMOS`、实时播放器） |
| `timeline.js` | 全片镜头时长表（画面与配乐共用） |
| `capture-lib.mjs` / `capture.mjs` | 真实页面虚拟时钟采集，输出 `clips/*.webm`、`clips/marks.json(.js)`、`clips/cut_*.png` |
| `wb-cdp.mjs` / `wb-record.mjs` / `wb-edit.mjs` | 后台连接并录制本机 WorkBuddy → `clips/wb_real.mp4`，剪辑为 `clips/wb_edit.webm` + 时间映射 `clips/wb_edit.js(on)` |
| `soundtrack.mjs` | 合成配乐与音效 → `soundtrack.wav` |
| `render.mjs` | 逐帧导出 MP4（`--stills` 出静帧自检） |

## 生成

```bash
node promo/capture.mjs        # 采集真实演示片段（约 5 分钟）
# WorkBuddy 实录（需先启动后端，并以调试端口启动 WorkBuddy：agent-desktop launch <WorkBuddy.exe> --cdp 9333；
# 录前把后端草稿 1 恢复为 pending，boss-workbench MCP 需在 WorkBuddy 中已信任并启用）
WB_REAL_NAMES=你的账号名 node promo/wb-record.mjs   # 后台录制（约 1.5 分钟）；账号名只从环境变量传入，用于出镜替换
node promo/wb-edit.mjs        # 剪辑加速
node promo/soundtrack.mjs     # 生成配乐（约 10 秒）
node promo/render.mjs         # 导出 1080p30 → promo/out/
node promo/render.mjs --stills 30,45,60   # 只截静帧检查
```

浏览器预览：在项目根目录起静态服务后打开 `/promo/film.html`（空格播放、←/→ 跳转、F 全屏）。
需要 Node 18+、ffmpeg、playwright（或通过 `NODE_PATH` 复用本机已有的 playwright-core）。

## 改动后

- 改了产品页面或演示脚本：重跑 `capture.mjs`，按 `clips/marks.json` 的 `duration` 更新 `timeline.js` 的 `CLIP`，
  再检查 `film.html` 中 `DEMOS` 的相机表是否仍对准。
- 改了任何镜头时长：重跑 `soundtrack.mjs`（音效自动跟随），再渲染。
