import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'weflow-wechat-mcp.mjs');
const SECRET = 'mcp-secret-token-never-expose';

function withTempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'weflow-mcp-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

async function mockWeFlow(t, handler) {
  const calls = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    calls.push({ pathname: url.pathname, searchParams: url.searchParams, auth: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/health') {
      res.end(JSON.stringify({ status: 'ok', apiVersion: '2', version: '6.0.0' }));
      return;
    }
    handler(url, res, req);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return { endpoint: `http://127.0.0.1:${server.address().port}`, calls };
}

function spawnMcpClient(t, args = [], env = {}, binPath = BIN) {
  const child = spawn(process.execPath, [binPath, ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const pending = new Map();
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });

  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
  rl.on('line', line => {
    const msg = JSON.parse(line);
    const key = String(msg.id);
    const waiter = pending.get(key);
    if (waiter) {
      pending.delete(key);
      waiter.resolve(msg);
    }
  });

  child.once('exit', (code, signal) => {
    for (const [key, waiter] of pending) {
      pending.delete(key);
      waiter.reject(new Error(`MCP server exited unexpectedly (code=${code}, signal=${signal}) while waiting for id=${key}`));
    }
  });

  t.after(async () => {
    rl.close();
    if (!child.killed && child.exitCode === null) {
      child.stdin.end();
      let timer;
      await Promise.race([
        once(child, 'close'),
        new Promise(resolve => {
          timer = setTimeout(() => { child.kill(); resolve(); }, 1000);
          timer.unref();
        }),
      ]);
      if (timer) clearTimeout(timer);
    }
  });

  let nextId = 1;
  return {
    child,
    get stderr() { return stderr; },
    sendRaw(raw) {
      const idKey = 'null';
      return new Promise((resolve, reject) => {
        pending.set(idKey, { resolve, reject });
        child.stdin.write(`${raw}\n`);
      });
    },
    notify(method, params) {
      const msg = { jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) };
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    },
    request(method, params, explicitId) {
      const id = explicitId ?? nextId++;
      return new Promise((resolve, reject) => {
        pending.set(String(id), { resolve, reject });
        const msg = { jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) };
        child.stdin.write(`${JSON.stringify(msg)}\n`);
      });
    },
    hasPending(id) {
      return pending.has(String(id));
    },
    clearPending(id) {
      pending.delete(String(id));
    },
  };
}

test('MCP stdio server completes handshake, lists 4 read-only tools, executes queries and hides token', async t => {
  const dir = withTempDir(t);
  const cfgPath = path.join(dir, 'config.json');
  writeFileSync(cfgPath, JSON.stringify({
    current_profile: 'default',
    profiles: { default: { http_api_token: SECRET } },
  }));

  const { endpoint, calls } = await mockWeFlow(t, (url, res) => {
    if (url.pathname === '/api/chat/sessions') {
      res.end(JSON.stringify({
        success: true,
        data: [{ username: 'course@chatroom', displayName: '课题组通知群', sortTimestamp: 1794300000 }],
      }));
      return;
    }
    if (url.pathname === '/api/chat/messages') {
      res.end('{"success":true,"data":[{"localId":9223372036854775807,"sortSeq":9223372036854775806,"serverId":"18446744073709551615","parsedContent":"周四提交材料","messageKey":"msg_1","_cursor":"cur_1"}]}');
      return;
    }
    if (url.pathname === '/api/chat/search') {
      assert.equal(url.searchParams.get('keyword'), '100% & 材料');
      res.end(JSON.stringify({
        success: true,
        data: [{ localId: 2, serverId: '99', parsedContent: '100% & 材料汇总', messageKey: 'msg_2', _cursor: 'cur_2' }],
      }));
    }
  });

  const client = spawnMcpClient(t, ['--endpoint', endpoint], {
    WEFLOW_HTTP_TOKEN: '',
    WEFLOW_CONFIG_PATH: cfgPath,
  });

  const init = await client.request('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'test-client', version: '1.0.0' },
  });
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.equal(init.result.serverInfo.name, 'weflow-wechat-mcp');
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
  client.notify('notifications/initialized');

  const pong = await client.request('ping');
  assert.deepEqual(pong.result, {});

  const listed = await client.request('tools/list');
  assert.deepEqual(
    listed.result.tools.map(tool => tool.name),
    ['wechat_status', 'wechat_sessions', 'wechat_messages', 'wechat_search'],
  );
  for (const tool of listed.result.tools) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.destructiveHint, false);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
  }

  const statusRes = await client.request('tools/call', { name: 'wechat_status', arguments: {} });
  assert.equal(statusRes.result.isError, false);
  const statusJson = JSON.parse(statusRes.result.content[0].text);
  assert.deepEqual(statusJson, {
    reachable: true,
    version: '6.0.0',
    apiVersion: '2',
    tokenAvailable: true,
    tokenSource: 'weflow-config',
  });
  assert.equal(JSON.stringify(statusRes).includes(SECRET), false);

  const sessionsRes = await client.request('tools/call', { name: 'wechat_sessions', arguments: { keyword: '课题组' } });
  assert.equal(sessionsRes.result.isError, false);
  assert.equal(JSON.parse(sessionsRes.result.content[0].text).sessions[0].username, 'course@chatroom');
  assert.equal(calls.at(-1).auth, `Bearer ${SECRET}`);

  const msgRes = await client.request('tools/call', {
    name: 'wechat_messages',
    arguments: { sessionId: 'course@chatroom', sinceIso: '2026-12-01' },
  });
  assert.equal(msgRes.result.isError, false);
  const msgJson = JSON.parse(msgRes.result.content[0].text);
  assert.equal(msgJson.messages[0].localId, '9223372036854775807');
  assert.equal(msgJson.messages[0].serverId, '18446744073709551615');

  const searchRes = await client.request('tools/call', {
    name: 'wechat_search',
    arguments: { sessionId: 'course@chatroom', keyword: '100% & 材料', startIso: '2026-11-01', endIso: '2026-12-08' },
  });
  assert.equal(searchRes.result.isError, false);
  assert.equal(JSON.parse(searchRes.result.content[0].text).messages[0].parsedContent, '100% & 材料汇总');
  assert.equal(client.stderr, '');
});

test('MCP stdio server handles invalid JSON, unknown tools/methods, HTTP errors and cancellation', async t => {
  let requestArrived;
  const arrivedPromise = new Promise(resolve => { requestArrived = resolve; });
  let resolveAborted;
  const abortedPromise = new Promise(resolve => { resolveAborted = resolve; });

  const { endpoint } = await mockWeFlow(t, (url, res, req) => {
    if (url.pathname === '/api/chat/sessions') {
      req.once('close', () => resolveAborted());
      requestArrived();
      res.write(' ');
      return;
    }
    res.writeHead(401);
    res.end(SECRET);
  });

  const client = spawnMcpClient(t, ['--endpoint', endpoint], { WEFLOW_HTTP_TOKEN: SECRET });

  const parseErr = await client.sendRaw('{not json');
  assert.equal(parseErr.error.code, -32700);

  const badMethod = await client.request('resources/list');
  assert.equal(badMethod.error.code, -32601);

  const badTool = await client.request('tools/call', { name: 'no_such_tool', arguments: {} });
  assert.equal(badTool.error.code, -32602);

  const toolValidationErr = await client.request('tools/call', {
    name: 'wechat_messages',
    arguments: { sessionId: 'one', limit: 999 },
  });
  assert.equal(toolValidationErr.result.isError, true);
  assert.match(toolValidationErr.result.content[0].text, /limit/);

  const authErr = await client.request('tools/call', {
    name: 'wechat_search',
    arguments: { sessionId: 'one', keyword: 'test' },
  });
  assert.equal(authErr.result.isError, true);
  assert.equal(authErr.result.content[0].text.includes(SECRET), false);
  assert.match(authErr.result.content[0].text, /拒绝访问/);

  // Test in-flight cancellation aborts the upstream HTTP request and suppresses late response
  const cancelId = 9001;
  const cancelledReq = client.request('tools/call', { name: 'wechat_sessions', arguments: {} }, cancelId);
  cancelledReq.catch(() => {});
  await arrivedPromise;
  client.notify('notifications/cancelled', { requestId: cancelId, reason: 'client cancelled' });
  await abortedPromise;
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(client.hasPending(cancelId), true);
  client.clearPending(cancelId);
});
