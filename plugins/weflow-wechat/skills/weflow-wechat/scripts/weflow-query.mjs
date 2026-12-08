#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ENDPOINT, MAX_PAGE_SIZE } from './config.js';
import { resolveLocalToken } from './token.mjs';
import { WeFlowHistory } from './weflow.js';

const SUBCOMMANDS = new Set(['status', 'sessions', 'messages', 'search']);

const FLAG_DEFS = {
  '--endpoint': { target: 'config', key: 'endpoint', type: 'string' },
  '--token-ref': { target: 'config', key: 'tokenRef', type: 'string' },
  '--timeout-ms': { target: 'config', key: 'timeoutMs', type: 'int' },
  '--session-id': { target: 'args', key: 'sessionId', type: 'string' },
  '--session': { target: 'args', key: 'sessionId', type: 'string' },
  '--keyword': { target: 'args', key: 'keyword', type: 'string' },
  '--keyword-base64': { target: 'args', key: 'keywordBase64', type: 'string' },
  '--limit': { target: 'args', key: 'limit', type: 'int' },
  '--offset': { target: 'args', key: 'offset', type: 'int' },
  '--before': { target: 'args', key: 'before', type: 'string' },
  '--after': { target: 'args', key: 'after', type: 'string' },
  '--since': { target: 'args', key: 'since', type: 'int' },
  '--since-iso': { target: 'args', key: 'sinceIso', type: 'string' },
  '--start': { target: 'args', key: 'start', type: 'int' },
  '--end': { target: 'args', key: 'end', type: 'int' },
  '--start-iso': { target: 'args', key: 'startIso', type: 'string' },
  '--end-iso': { target: 'args', key: 'endIso', type: 'string' },
};

function printJson(payload, compact = false, code = 0) {
  const indent = compact ? undefined : 2;
  process.stdout.write(`${JSON.stringify(payload, null, indent)}\n`);
  process.exitCode = code;
}

function parseStrictInt(raw, label) {
  if (typeof raw === 'number' && Number.isSafeInteger(raw)) return raw;
  if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
    const num = Number(raw.trim());
    if (Number.isSafeInteger(num)) return num;
  }
  throw new Error(`${label} 须为有效整数。`);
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

async function readStdinText() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '');
}

function parseJsonObject(rawText, sourceLabel) {
  let parsed;
  try {
    parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new Error(`${sourceLabel} JSON 解析失败: ${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${sourceLabel} 必须提供 JSON 对象。`);
  }
  return parsed;
}

function usagePayload() {
  return {
    ok: true,
    usage: 'weflow-query.mjs <status|sessions|messages|search> [options]',
    subcommands: ['status', 'sessions', 'messages', 'search'],
    defaults: {
      endpoint: DEFAULT_ENDPOINT,
      tokenRef: 'WEFLOW_HTTP_TOKEN',
      timeoutMs: 15000,
      maxPageSize: MAX_PAGE_SIZE,
    },
    options: [
      '--endpoint <url>',
      '--token-ref <name>',
      '--timeout-ms <int>',
      '--session-id <id>',
      '--keyword <text>',
      '--keyword-base64 <b64>',
      '--limit <int>',
      '--offset <int>',
      '--before <cursor>',
      '--after <cursor>',
      '--since <unix_sec>',
      '--since-iso <iso>',
      '--start <unix_sec>',
      '--end <unix_sec>',
      '--start-iso <iso>',
      '--end-iso <iso>',
      '--args-json <json>',
      '--args-file <path>',
      '--stdin',
      '--compact',
    ],
  };
}

function parseCliTokens(argv) {
  if (argv.length === 0 || argv[0] === '-h' || argv[0] === '--help') {
    return { help: true, compact: argv.includes('--compact') };
  }
  const subcommand = argv[0];
  if (!SUBCOMMANDS.has(subcommand)) {
    throw new Error(`未知子命令 "${subcommand}"，可选: status, sessions, messages, search`);
  }

  const parsed = {
    help: false,
    subcommand,
    compact: false,
    useStdin: false,
    argsJson: undefined,
    argsFile: undefined,
    cliConfig: {},
    cliArgs: {},
  };

  for (let i = 1; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '-h' || flag === '--help') {
      return { help: true, compact: parsed.compact };
    }
    if (flag === '--compact') {
      parsed.compact = true;
      continue;
    }
    if (flag === '--stdin') {
      parsed.useStdin = true;
      continue;
    }
    if (flag === '--args-json' || flag === '--args-file') {
      if (i + 1 >= argv.length) throw new Error(`参数 ${flag} 缺少值。`);
      if (flag === '--args-json') parsed.argsJson = argv[++i];
      else parsed.argsFile = argv[++i];
      continue;
    }
    const def = FLAG_DEFS[flag];
    if (!def) {
      throw new Error(`未知参数: ${flag}`);
    }
    if (i + 1 >= argv.length) {
      throw new Error(`参数 ${flag} 缺少值。`);
    }
    const rawVal = argv[++i];
    const value = def.type === 'int' ? parseStrictInt(rawVal, flag) : rawVal;
    if (def.target === 'config') {
      parsed.cliConfig[def.key] = value;
    } else {
      if (def.key === 'keyword' && 'keywordBase64' in parsed.cliArgs) {
        throw new Error('--keyword 与 --keyword-base64 不能同时使用。');
      }
      if (def.key === 'keywordBase64' && 'keyword' in parsed.cliArgs) {
        throw new Error('--keyword 与 --keyword-base64 不能同时使用。');
      }
      if (def.key === 'since' && 'sinceIso' in parsed.cliArgs) throw new Error('--since 与 --since-iso 不能同时使用。');
      if (def.key === 'sinceIso' && 'since' in parsed.cliArgs) throw new Error('--since 与 --since-iso 不能同时使用。');
      if (def.key === 'start' && 'startIso' in parsed.cliArgs) throw new Error('--start 与 --start-iso 不能同时使用。');
      if (def.key === 'startIso' && 'start' in parsed.cliArgs) throw new Error('--start 与 --start-iso 不能同时使用。');
      if (def.key === 'end' && 'endIso' in parsed.cliArgs) throw new Error('--end 与 --end-iso 不能同时使用。');
      if (def.key === 'endIso' && 'end' in parsed.cliArgs) throw new Error('--end 与 --end-iso 不能同时使用。');
      parsed.cliArgs[def.key] = value;
    }
  }
  return parsed;
}

function normalizeQueryArgs(raw) {
  const args = { ...raw };
  if (typeof args.keywordBase64 === 'string') {
    args.keyword = Buffer.from(args.keywordBase64, 'base64').toString('utf8');
    delete args.keywordBase64;
  }
  if (typeof args.sinceIso === 'string') {
    args.since = parseIsoToUnixSeconds(args.sinceIso, 'since');
    delete args.sinceIso;
  }
  if (typeof args.startIso === 'string') {
    args.start = parseIsoToUnixSeconds(args.startIso, 'start');
    delete args.startIso;
  }
  if (typeof args.endIso === 'string') {
    args.end = parseIsoToUnixSeconds(args.endIso, 'end');
    delete args.endIso;
  }
  for (const key of ['limit', 'offset', 'since', 'start', 'end']) {
    if (args[key] !== undefined && typeof args[key] !== 'number') {
      args[key] = parseStrictInt(args[key], key);
    }
  }
  return args;
}

async function run() {
  const parsed = parseCliTokens(process.argv.slice(2));
  if (parsed.help) {
    printJson(usagePayload(), parsed.compact, 0);
    return;
  }

  let baseInput = {};
  if (parsed.argsFile) {
    const fileText = readFileSync(path.resolve(parsed.argsFile), 'utf8');
    baseInput = { ...baseInput, ...parseJsonObject(fileText, '--args-file') };
  }
  if (parsed.argsJson !== undefined) {
    baseInput = { ...baseInput, ...parseJsonObject(parsed.argsJson, '--args-json') };
  }
  if (parsed.useStdin) {
    const stdinText = await readStdinText();
    if (stdinText.trim()) {
      baseInput = { ...baseInput, ...parseJsonObject(stdinText, '--stdin') };
    }
  }

  const configInput = {};
  for (const key of ['endpoint', 'tokenRef', 'timeoutMs']) {
    if (baseInput[key] !== undefined) {
      configInput[key] = key === 'timeoutMs' ? parseStrictInt(baseInput[key], 'timeoutMs') : baseInput[key];
      delete baseInput[key];
    }
  }
  Object.assign(configInput, parsed.cliConfig);

  const queryInput = normalizeQueryArgs({ ...baseInput, ...parsed.cliArgs });
  const history = new WeFlowHistory(configInput, async ref => resolveLocalToken(ref).token);

  try {
    if (parsed.subcommand === 'status') {
      const statusResult = await history.status();
      const resolved = resolveLocalToken(history.config.tokenRef);
      printJson({
        ok: true,
        ...statusResult,
        endpoint: history.config.endpoint,
        tokenRef: history.config.tokenRef,
        tokenAvailable: Boolean(resolved.token),
        tokenSource: resolved.source,
      }, parsed.compact, 0);
      return;
    }

    if (parsed.subcommand === 'sessions') {
      const result = await history.sessions(queryInput);
      printJson({ ok: true, ...result }, parsed.compact, 0);
      return;
    }

    if (parsed.subcommand === 'messages') {
      const result = await history.messages(queryInput);
      printJson({ ok: true, ...result }, parsed.compact, 0);
      return;
    }

    if (parsed.subcommand === 'search') {
      const result = await history.search(queryInput);
      printJson({ ok: true, ...result }, parsed.compact, 0);
    }
  } finally {
    history.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch(err => {
    const compact = process.argv.includes('--compact');
    printJson({ ok: false, error: err?.message || String(err) }, compact, 1);
  });
}
