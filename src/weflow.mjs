import { request } from 'node:http';
import {
  MAX_PAGE_SIZE,
  MAX_RESPONSE_BYTES,
  SESSION_SCAN_LIMIT,
  parseIsoToUnixSeconds,
  readConfig,
} from './config.mjs';

const MESSAGE_FIELDS = [
  'localId', 'serverId', 'localType', 'createTime', 'sortSeq', 'isSend', 'senderUsername',
  'parsedContent', 'quotedContent', 'quotedSender', 'messageKey', '_cursor', '_session_id',
];
const SESSION_FIELDS = [
  'username', 'type', 'unreadCount', 'sortTimestamp', 'lastTimestamp',
  'lastMsgType', 'displayName', 'selfWxid', 'lastMsgSender', 'lastSenderDisplayName',
];
const READ_ROUTES = new Set(['/api/chat/sessions', '/api/chat/messages', '/api/chat/search']);

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function integer(value, fallback, min, max, label) {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < min || result > max) {
    throw new Error(`${label} 须为 ${min} 至 ${max} 的整数。`);
  }
  return result;
}

function text(value, label, maxLength = 2048) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    throw new Error(`${label} 须为 1 至 ${maxLength} 字符的非空文本。`);
  }
  return value;
}

function pick(value, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]));
}

function fetchJson(config, path, params, token, signal) {
  signal?.throwIfAborted();
  const url = new URL(path, config.endpoint);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: 'GET',
      agent: false,
      signal,
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const timer = setTimeout(() => req.destroy(new Error('WeFlow 请求超时。')), config.timeoutMs);
    req.once('close', () => clearTimeout(timer));
    req.once('error', () => reject(new Error(signal?.aborted ? '微信历史查询已取消。' : 'WeFlow 连接失败或请求超时，请检查服务地址和运行状态。')));
    req.once('response', response => {
      response.once('error', () => reject(new Error('WeFlow 响应中断，请重新查询。')));
      const status = response.statusCode ?? 0;
      if (status !== 200) {
        response.resume();
        req.destroy();
        reject(new Error(status === 401 || status === 403
          ? 'WeFlow 拒绝访问，请检查 WEFLOW_HTTP_TOKEN 或 WeFlow 配置中的 API 令牌。'
          : `WeFlow 返回 HTTP ${status}，请核对服务版本和查询参数。`));
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > MAX_RESPONSE_BYTES) {
          req.destroy();
          reject(new Error('WeFlow 响应超过 4 MiB，请缩小查询页或日期范围。'));
          return;
        }
        chunks.push(chunk);
      });
      response.once('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'), (key, value, context) => {
            // Node 24 retains each numeric token, preserving WeChat's 64-bit IDs.
            return key !== 'serverId' && typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)
              ? context.source
              : value;
          }));
        } catch {
          reject(new Error('WeFlow 返回了无效的 JSON。'));
        }
      });
    });
    req.end();
  });
}

/**
 * Read-only client for local WeFlow Rust CLI HTTP API v2.
 */
export class WeFlowHistory {
  constructor(config, resolveToken) {
    this.config = readConfig(config);
    this.resolveToken = resolveToken;
    this.controller = new AbortController();
  }

  close() {
    this.controller.abort();
  }

  async status(signal) {
    const value = await fetchJson(this.config, '/health', {}, undefined, this.signal(signal));
    if (!record(value) || value.status !== 'ok' || String(value.apiVersion) !== '2' || typeof value.version !== 'string') {
      throw new Error('需要 WeFlow Rust CLI 的 API v2，已核验版本为 v6.0.0。');
    }
    return { reachable: true, version: value.version, apiVersion: '2' };
  }

  signal(signal) {
    return signal ? AbortSignal.any([signal, this.controller.signal]) : this.controller.signal;
  }

  async query(path, params, signal) {
    if (!READ_ROUTES.has(path)) throw new Error('微信历史插件仅支持会话、消息和搜索查询。');
    const combined = this.signal(signal);
    combined.throwIfAborted();
    const token = await this.resolveToken(this.config.tokenRef);
    combined.throwIfAborted();
    if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token)) {
      throw new Error(`请先配置 ${this.config.tokenRef}（环境变量或 WeFlow 配置 http_api_token），值为 WeFlow API 令牌。`);
    }
    await this.status(combined);
    const result = await fetchJson(this.config, path, params, token, combined);
    if (!record(result) || result.success !== true || !Array.isArray(result.data)) {
      throw new Error('WeFlow 查询失败或返回结构不兼容，请在 WeFlow 中检查账号、数据库密钥及查询范围。');
    }
    return result.data;
  }

  async sessions(args = {}, signal) {
    const limit = integer(args.limit, 20, 1, MAX_PAGE_SIZE, 'limit');
    const offset = integer(args.offset, 0, 0, 1000000, 'offset');
    const keyword = args.keyword === undefined ? '' : text(args.keyword, 'keyword', 200).toLocaleLowerCase();
    const rows = await this.query('/api/chat/sessions', {
      limit: SESSION_SCAN_LIMIT + 1,
      fields: SESSION_FIELDS.join(','),
    }, signal);
    if (rows.some(row => !record(row) || typeof row.username !== 'string' || typeof row.displayName !== 'string')) {
      throw new Error('WeFlow 会话结构不兼容。');
    }
    const sourceTruncated = rows.length > SESSION_SCAN_LIMIT;
    const matches = rows.slice(0, SESSION_SCAN_LIMIT).filter(
      row => !keyword || row.username.toLocaleLowerCase().includes(keyword) || row.displayName.toLocaleLowerCase().includes(keyword),
    );
    return {
      sessions: matches.slice(offset, offset + limit).map(row => pick(row, SESSION_FIELDS)),
      nextOffset: offset + limit < matches.length ? offset + limit : null,
      matchedCount: matches.length,
      sourceTruncated,
    };
  }

  async messages(args = {}, signal) {
    if (!record(args)) throw new Error('参数须为对象。');
    const sessionId = text(args.sessionId, 'sessionId', 256);
    const limit = integer(args.limit, 50, 1, MAX_PAGE_SIZE, 'limit');
    const anchors = ['before', 'after', 'since', 'sinceIso'].filter(key => args[key] !== undefined);
    if (anchors.length > 1) throw new Error('before、after、since、sinceIso 每次使用一项。');
    const before = args.before === undefined ? undefined : text(args.before, 'before', 4096);
    const after = args.after === undefined ? undefined : text(args.after, 'after', 4096);
    const since = args.sinceIso !== undefined
      ? parseIsoToUnixSeconds(args.sinceIso, 'since')
      : args.since === undefined
        ? undefined
        : integer(args.since, 0, 0, 2147483647, 'since');
    const rows = await this.query('/api/chat/messages', {
      'session-id': sessionId,
      limit,
      parsed: true,
      fields: MESSAGE_FIELDS.join(','),
      before,
      after,
      since,
    }, signal);
    return this.messagePage(rows, sessionId, limit);
  }

  async search(args = {}, signal) {
    if (!record(args)) throw new Error('参数须为对象。');
    const sessionId = text(args.sessionId, 'sessionId', 256);
    const keyword = text(args.keyword, 'keyword', 200);
    const limit = integer(args.limit, 50, 1, MAX_PAGE_SIZE, 'limit');
    const offset = integer(args.offset, 0, 0, 1000000, 'offset');
    if (args.start !== undefined && args.startIso !== undefined) {
      throw new Error('start 与 startIso 不可同时指定。');
    }
    if (args.end !== undefined && args.endIso !== undefined) {
      throw new Error('end 与 endIso 不可同时指定。');
    }
    const start = args.startIso !== undefined
      ? parseIsoToUnixSeconds(args.startIso, 'start')
      : args.start === undefined
        ? undefined
        : integer(args.start, 0, 1, 2147483647, 'start');
    const end = args.endIso !== undefined
      ? parseIsoToUnixSeconds(args.endIso, 'end')
      : args.end === undefined
        ? undefined
        : integer(args.end, 0, 1, 2147483647, 'end');
    if (start !== undefined && end !== undefined && start > end) {
      throw new Error('start 须小于或等于 end。');
    }
    const rows = await this.query('/api/chat/search', {
      'session-id': sessionId,
      keyword,
      limit,
      offset,
      start,
      end,
      parsed: true,
      fields: MESSAGE_FIELDS.join(','),
    }, signal);
    const page = this.messagePage(rows, sessionId, limit);
    return { ...page, nextOffset: rows.length === limit ? offset + rows.length : null };
  }

  messagePage(rows, sessionId, limit) {
    if (rows.length > limit || rows.some(row => !record(row) || typeof row.serverId !== 'string' || typeof row.parsedContent !== 'string' || typeof row.messageKey !== 'string' || typeof row._cursor !== 'string')) {
      throw new Error('WeFlow 消息结构不兼容，请使用 API v2 的 parsed 消息接口。');
    }
    return {
      sessionId,
      order: 'newest_first',
      messages: rows.map(row => pick(row, MESSAGE_FIELDS)),
      olderCursor: rows.at(-1)?._cursor ?? null,
      newerCursor: rows[0]?._cursor ?? null,
      pageFull: rows.length === limit,
    };
  }
}
