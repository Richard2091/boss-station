"""微信 4.x 只读读取：按需查询 + 实时推送 + Hook。

- incremental.py   页级增量解密镜像（WAL 增量 + 按页 HMAC 指纹，密钥只派生一次）
- live_reader.py   会话 / 历史 / 搜索 + 实时新消息，整理成 Agent 好用的字段
- events.py        进程内事件总线（SSE / 长轮询 / MCP 消费）
- hooks.py         「收到/发出消息、命中关键词 → 推手机 / 研判 / 草稿 / 日志 / 本机命令」
- monitor.py       后端常驻监听线程
- __main__.py      命令行（python -m app.wechat_realtime ...）

cipher_decrypt.py / wal_snapshot.py / message_reader.py / db_detector.py 参考了 WeChatDataAnalysis
的 SQLCipher 4 页格式与消息解码思路；该上游仓库未声明开源许可证，对外分发前请确认授权或改写。
不包含任何取密钥（内存扫描 / 注入 / 远程服务）能力：密钥需用户自行提供。
全部只读：不调用微信接口，不发送消息，不写微信的任何文件。
"""
