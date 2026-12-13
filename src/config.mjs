export const DEFAULT_ENDPOINT = 'http://127.0.0.1:18108';
export const MAX_PAGE_SIZE = 100;
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const SESSION_SCAN_LIMIT = 5000;

/**
 * Validate and freeze the loopback-only WeFlow HTTP client configuration.
 */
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

/**
 * Convert a YYYY-MM-DD date or ISO-8601 datetime string into Unix seconds.
 */
export function parseIsoToUnixSeconds(value, boundary = 'start') {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${boundary} 时间格式无效。`);
  }
  const text = value.trim();
  const minSeconds = boundary === 'since' ? 0 : 1;
  const maxSeconds = 2147483647;
  let seconds;

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const isEnd = boundary === 'end';
    const d = new Date(year, month - 1, day, isEnd ? 23 : 0, isEnd ? 59 : 0, isEnd ? 59 : 0);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
      throw new Error(`${boundary} 日期不存在: ${text}`);
    }
    seconds = Math.floor(d.getTime() / 1000);
  } else {
    const ms = Date.parse(text);
    if (!Number.isFinite(ms)) {
      throw new Error(`${boundary} ISO 时间格式无效: ${text}`);
    }
    seconds = Math.floor(ms / 1000);
  }

  if (!Number.isSafeInteger(seconds) || seconds < minSeconds || seconds > maxSeconds) {
    throw new Error(`${boundary} 时间换算结果须在 ${minSeconds} 至 ${maxSeconds} 秒范围内。`);
  }
  return seconds;
}
