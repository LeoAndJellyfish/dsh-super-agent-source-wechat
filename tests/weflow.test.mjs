import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { once } from 'node:events';
import { readConfig, MAX_RESPONSE_BYTES } from '../config.js';
import { WeFlowHistory } from '../weflow.js';

const secret = 'fixture-token-never-returned';
const row = (id, extra = {}) => ({
  localId: id, serverId: '18446744073709551615', localType: 1, createTime: 1794300000 + id,
  sortSeq: 1794300000000 + id, isSend: 0, senderUsername: 'wxid_sender',
  parsedContent: `消息 ${id}`, messageKey: `message_0:${id}`, _cursor: `cursor:${id}`, ...extra,
});

async function fixture(t, handle, config = {}) {
  const calls = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    calls.push({ url, authorization: request.headers.authorization, method: request.method });
    response.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/health') response.end(JSON.stringify({ status: 'ok', apiVersion: '2', version: '6.0.0' }));
    else handle(url, response, request);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const history = new WeFlowHistory({ endpoint: `http://127.0.0.1:${server.address().port}`, ...config }, async () => secret);
  t.after(() => { history.close(); server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  return { history, calls, server };
}

function success(response, data) { response.end(JSON.stringify({ success: true, data })); }

test('accepts literal loopback origins and rejects aliases, paths and credentials', () => {
  assert.equal(readConfig({ endpoint: 'http://[::1]:18108/' }).endpoint, 'http://[::1]:18108');
  for (const endpoint of ['https://example.com', 'http://localhost:18108', 'http://127.1', 'http://2130706433', 'http://127.0.0.1:18108/config/list', 'http://user:secret@127.0.0.1', 'http://127.0.0.1?token=abc', 'http://127.0.0.1#x', 'http://127.0.0.1:99999']) {
    assert.throws(() => readConfig({ endpoint }), /endpoint/);
  }
  assert.throws(() => readConfig({ tokenRef: 'secret\nheader' }), /tokenRef/);
  assert.throws(() => readConfig({ timeoutMs: 0 }), /timeoutMs/);
});

test('status checks version without a token or a database read', async t => {
  const { history, calls } = await fixture(t, () => assert.fail('unexpected database access'));
  assert.deepEqual(await history.status(), { reachable: true, version: '6.0.0', apiVersion: '2' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].authorization, undefined);
});

test('sessions filter names and paginate the scanned list with honest truncation', async t => {
  const { history, calls } = await fixture(t, (url, response) => {
    assert.equal(url.pathname, '/api/chat/sessions');
    assert.equal(url.searchParams.get('limit'), '5001');
    assert.equal(url.searchParams.has('offset'), false);
    assert.equal(url.searchParams.get('fields').split(',').includes('summary'), false);
    success(response, [
      { username: 'one@chatroom', displayName: '课程 A', apiKey: secret },
      { username: 'two@chatroom', displayName: '课程 B' },
      { username: 'wxid_other', displayName: '其他', summary: '课程' },
    ]);
  });
  const first = await history.sessions({ keyword: '课程', limit: 1 });
  assert.deepEqual(first, { sessions: [{ username: 'one@chatroom', displayName: '课程 A' }], nextOffset: 1, matchedCount: 2, sourceTruncated: false });
  const second = await history.sessions({ keyword: '课程', limit: 1, offset: first.nextOffset });
  assert.equal(second.sessions[0].username, 'two@chatroom');
  assert.equal(second.nextOffset, null);
  assert.equal(calls.at(-1).authorization, `Bearer ${secret}`);
  assert.equal(calls.at(-1).method, 'GET');
  assert.equal(JSON.stringify(first).includes(secret), false);
});

test('sessions indicate a limited scan without treating its count as global', async t => {
  const { history } = await fixture(t, (_url, response) => success(response, Array.from({ length: 5001 }, (_, i) => ({ username: `id-${i}`, displayName: `name-${i}` }))));
  const result = await history.sessions({ keyword: 'name-5000' });
  assert.equal(result.sourceTruncated, true);
  assert.equal(result.matchedCount, 0);
});

test('reads latest and cursor pages, preserves IDs, references and repeated content', async t => {
  const { history, calls } = await fixture(t, (url, response) => {
    assert.equal(url.pathname, '/api/chat/messages');
    assert.equal(url.searchParams.get('session-id'), 'course@chatroom');
    assert.equal(url.searchParams.get('parsed'), 'true');
    assert.equal(url.searchParams.has('offset'), false);
    success(response, [row(2, { parsedContent: '相同内容', quotedContent: '上周原话', quotedSender: '老师', rawContent: 'raw XML', aesKey: secret }), row(1, { parsedContent: '相同内容' })]);
  });
  const latest = await history.messages({ sessionId: 'course@chatroom', limit: 2 });
  assert.equal(latest.messages.length, 2);
  assert.equal(latest.messages[0].serverId, '18446744073709551615');
  assert.equal(latest.messages[0].quotedContent, '上周原话');
  assert.equal(latest.messages[0].rawContent, undefined);
  assert.equal(latest.messages[0].aesKey, undefined);
  assert.equal(latest.olderCursor, 'cursor:1');
  assert.equal(latest.newerCursor, 'cursor:2');
  assert.equal(latest.pageFull, true);
  await history.messages({ sessionId: 'course@chatroom', before: latest.olderCursor });
  assert.equal(calls.at(-1).url.searchParams.get('before'), 'cursor:1');
  await history.messages({ sessionId: 'course@chatroom', after: latest.newerCursor });
  assert.equal(calls.at(-1).url.searchParams.get('after'), 'cursor:2');
  await history.messages({ sessionId: 'course@chatroom', since: 1794300000 });
  assert.equal(calls.at(-1).url.searchParams.get('since'), '1794300000');
});

test('search encodes literal keywords and inclusive Unix-second boundaries', async t => {
  const { history, calls } = await fixture(t, (url, response) => {
    assert.equal(url.pathname, '/api/chat/search');
    assert.equal(url.searchParams.get('keyword'), '100% & 中文_');
    assert.equal(url.searchParams.get('start'), '1794300000');
    assert.equal(url.searchParams.get('end'), '1794400000');
    success(response, [row(1, { _session_id: 'wxid_one' })]);
  });
  const result = await history.search({ sessionId: 'wxid_one', keyword: '100% & 中文_', start: 1794300000, end: 1794400000, limit: 1, offset: 2 });
  assert.equal(result.nextOffset, 3);
  assert.equal(result.messages[0]._session_id, 'wxid_one');
  assert.equal(calls.at(-1).url.searchParams.get('offset'), '2');
});

test('64-bit numeric message keys survive JSON parsing without rounding', async t => {
  const { history } = await fixture(t, (_url, response) => {
    response.end('{"success":true,"data":[{"localId":9223372036854775807,"sortSeq":9223372036854775806,"serverId":"18446744073709551615","parsedContent":"原消息","messageKey":"opaque","_cursor":"cursor"}]}');
  });
  const result = await history.messages({ sessionId: 'one' });
  assert.equal(result.messages[0].localId, '9223372036854775807');
  assert.equal(result.messages[0].sortSeq, '9223372036854775806');
});

test('invalid ranges, empty sessions and unbounded pages fail before HTTP', async t => {
  const { history, calls } = await fixture(t, () => assert.fail('unexpected query'));
  for (const args of [
    { sessionId: ' ' }, { sessionId: 'one', limit: 0 }, { sessionId: 'one', limit: 101 },
    { sessionId: 'one', before: 'x', after: 'y' }, { sessionId: 'one', since: -1 },
  ]) await assert.rejects(history.messages(args));
  await assert.rejects(history.search({ sessionId: 'one', keyword: 'x', start: 200, end: 100 }));
  await assert.rejects(history.search({ sessionId: 'one', keyword: 'x', start: 2147483648 }));
  await assert.rejects(history.query('/config/list', {}));
  assert.equal(calls.length, 0);
});

test('missing credentials fail before HTTP and credentials are resolved per query', async t => {
  const { history, calls } = await fixture(t, (_url, response) => success(response, []));
  let token;
  history.resolveToken = async () => token;
  await assert.rejects(history.sessions(), /WEFLOW_HTTP_TOKEN/);
  assert.equal(calls.length, 0);
  token = 'token-one';
  await history.sessions();
  assert.equal(calls.at(-1).authorization, 'Bearer token-one');
  token = 'token-two';
  await history.sessions();
  assert.equal(calls.at(-1).authorization, 'Bearer token-two');
});

test('empty message pages return terminal cursors', async t => {
  const { history } = await fixture(t, (_url, response) => success(response, []));
  assert.deepEqual(await history.messages({ sessionId: 'one' }), {
    sessionId: 'one', order: 'newest_first', messages: [], olderCursor: null, newerCursor: null, pageFull: false,
  });
});

test('rejects incompatible versions and malformed responses', async t => {
  const { history, server } = await fixture(t, (_url, response) => success(response, [row(1, { serverId: 9007199254740992 })]));
  await assert.rejects(history.messages({ sessionId: 'one' }), /结构不兼容/);
  server.removeAllListeners('request');
  server.on('request', (_request, response) => response.end(JSON.stringify({ status: 'ok', apiVersion: '1', version: 'legacy' })));
  await assert.rejects(history.sessions(), /API v2/);
});

test('HTTP failures and redirects never expose credentials or follow another URL', async t => {
  const { history, calls } = await fixture(t, (_url, response) => {
    response.writeHead(302, { Location: 'http://127.0.0.1:1/receive?secret=' + secret });
    response.end(secret);
  });
  await assert.rejects(history.sessions(), error => error.message.includes('HTTP 302') && !error.message.includes(secret));
  assert.equal(calls.length, 2);
});

test('response cap, wall-clock timeout, request cancellation and disposal close HTTP', async t => {
  const { history, server } = await fixture(t, (_url, response) => response.end('x'.repeat(MAX_RESPONSE_BYTES + 1)), { timeoutMs: 100 });
  await assert.rejects(history.sessions(), /4 MiB/);
  server.removeAllListeners('request');
  let reached;
  const arrived = new Promise(resolve => { reached = resolve; });
  server.on('request', (request, response) => {
    if (request.url === '/health') response.end(JSON.stringify({ status: 'ok', apiVersion: '2', version: '6.0.0' }));
    else { response.write(' '); reached(); }
  });
  await assert.rejects(history.sessions(), /超时/);
  const abort = new AbortController();
  const pending = history.sessions({}, abort.signal);
  await arrived;
  abort.abort();
  await assert.rejects(pending);
  history.close();
  await assert.rejects(history.sessions());
});
