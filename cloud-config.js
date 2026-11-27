/* ============================================================
 * 云服务公开配置（publicConfig）
 * 来自 workbuddy_cloud_service 激活结果，只包含可安全下发到前端的字段。
 * 换应用/重新激活时，把新返回的 endpoint / oauthRelayBaseUrl / publishableKey
 * 三个值替换到这里即可。secret key 永远不放在这里。
 * ============================================================ */
window.CLOUD_CONFIG = {
  endpoint: 'https://boss-workbench-demo-54001.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_8gRuEEvwTgrXbNcrDPmrJ5_rToC7uIu020FaCQH6XVlr5jQvMLGF87O'
};
