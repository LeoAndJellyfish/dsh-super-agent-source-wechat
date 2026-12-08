export const DEFAULT_ENDPOINT = 'http://127.0.0.1:18108';
export const MAX_PAGE_SIZE = 100;
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const SESSION_SCAN_LIMIT = 5000;

export function readConfig(config = {}) {
  const { endpoint = DEFAULT_ENDPOINT, tokenRef = 'WEFLOW_HTTP_TOKEN', timeoutMs = 15000 } = config;
  if (typeof endpoint !== 'string' || !/^http:\/\/(127\.0\.0\.1|\[::1\])(?::[1-9][0-9]{0,4})?\/?$/.test(endpoint)) {
    throw new Error('endpoint 须为本机 HTTP 地址，例如 http://127.0.0.1:18108。');
  }
  let origin;
  try {
    origin = new URL(endpoint).origin;
  } catch {
    throw new Error('endpoint 的端口无效。');
  }
  if (typeof tokenRef !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(tokenRef)) {
    throw new Error('tokenRef 须为有效的凭据或环境变量名称，例如 WEFLOW_HTTP_TOKEN。');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120000) {
    throw new Error('timeoutMs 须为 100 至 120000 的整数。');
  }
  return Object.freeze({ endpoint: origin, tokenRef, timeoutMs });
}
