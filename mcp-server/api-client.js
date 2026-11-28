/**
 * 后端 API 客户端（MCP Server 专用）
 * - 服务账号登录拿 JWT，token 复用、过期自动重登
 * - 所有请求带 Bearer token；工具层不感知鉴权细节
 * 配置（环境变量，见 mcp-config.snippet.json）：
 *   WORKBENCH_API_BASE   默认 http://127.0.0.1:8000
 *   WORKBENCH_TENANT     租户 slug，默认 default
 *   WORKBENCH_USER       服务账号，默认 admin
 *   WORKBENCH_PASSWORD   服务账号密码，默认 admin123
 */

const API_BASE = (process.env.WORKBENCH_API_BASE || 'http://127.0.0.1:8000').replace(/\/$/, '');
const TENANT = process.env.WORKBENCH_TENANT || 'default';
const USER = process.env.WORKBENCH_USER || 'admin';
const PASSWORD = process.env.WORKBENCH_PASSWORD || 'admin123';

let token = null;

async function login() {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASSWORD, tenant: TENANT }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`后端登录失败（${res.status}）：${text}。请检查 WORKBENCH_USER/PASSWORD/TENANT 与种子账号。`);
  }
  const data = await res.json();
  token = data.access_token;
  return token;
}

/** 调后端 API，401 时自动重登一次 */
async function api(path, options = {}) {
  if (!token) await login();
  const doFetch = () => fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });

  let res = await doFetch();
  if (res.status === 401) {
    await login();
    res = await doFetch();
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`后端 API 错误（${res.status}）${path}：${text}`);
  }
  return res.json();
}

const get = (path) => api(path);
const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) });
const put = (path, body) => api(path, { method: 'PUT', body: JSON.stringify(body || {}) });

module.exports = { get, post, put, API_BASE, TENANT, USER };
