import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Context } from '@deepseek-ai/cordis';
import ToolsService from '@deepseek-ai/dsh-tools';
import * as plugin from '../index.js';

async function host(t) {
  const root = new Context();
  const dependencies = root.plugin({
    name: 'wechat-fixture-dependencies',
    apply(ctx) {
      ctx.provide('systemPrompt', { tools() {} });
      ctx.provide('credentials', { async resolve() { return { value: 'test-token' }; } });
    },
  });
  await dependencies.await();
  await root.plugin(ToolsService).await();
  t.after(() => root.fiber.dispose());
  return root;
}

test('installs four native DSH tools and removes them on unload and reload', async t => {
  const root = await host(t);
  const fork = root.plugin(plugin, {});
  await fork.await();
  const expected = ['wechat_status', 'wechat_sessions', 'wechat_messages', 'wechat_search'];
  assert.deepEqual(root.tools.schemas().map(tool => tool.name), expected);
  assert.equal(root.tools.get('wechat_search').parameters.properties.start.type, 'integer');
  await assert.rejects(root.tools.get('wechat_messages').execute({ sessionId: 'one', limit: 'many' }, {}), /invalid arguments/);
  await assert.rejects(root.tools.get('wechat_messages').execute({ sessionId: 'one', limit: 0 }, {}), /limit/);
  await fork.dispose();
  assert.deepEqual(root.tools.schemas(), []);
  await root.plugin(plugin, {}).await();
  assert.deepEqual(root.tools.schemas().map(tool => tool.name), expected);
});

test('native tool body and rendered result read history through the actual SDK', async t => {
  const root = await host(t);
  const calls = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    calls.push(url.pathname);
    if (url.pathname === '/health') response.end(JSON.stringify({ status: 'ok', apiVersion: '2', version: '6.0.0' }));
    else {
      assert.equal(request.headers.authorization, 'Bearer test-token');
      response.end(JSON.stringify({ success: true, data: [{
        localId: 1, serverId: '9007199254740993', localType: 1, createTime: 1794300000,
        sortSeq: 1794300000000, isSend: 0, senderUsername: 'teacher',
        parsedContent: '周五交报告', quotedSender: '同学', quotedContent: '上一条要求', messageKey: 'message_0:1', _cursor: 'opaque',
      }] }));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  await root.plugin(plugin, { endpoint: `http://127.0.0.1:${server.address().port}` }).await();
  const tool = root.tools.get('wechat_messages');
  const args = { sessionId: 'course@chatroom' };
  const result = await tool.execute(args, { signal: new AbortController().signal });
  assert.equal(result.messages[0].parsedContent, '周五交报告');
  assert.equal(result.messages[0].serverId, '9007199254740993');
  assert.deepEqual(JSON.parse(tool.output.render(args, result)[0].text), result);
  assert.deepEqual(calls, ['/health', '/api/chat/messages']);
});

test('disposing the DSH plugin aborts an in-flight query', { timeout: 2000 }, async t => {
  const root = await host(t);
  let notify;
  const reached = new Promise(resolve => { notify = resolve; });
  const server = createServer((request, response) => {
    if (request.url === '/health') response.end(JSON.stringify({ status: 'ok', apiVersion: '2', version: '6.0.0' }));
    else { response.write(' '); notify(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const fork = root.plugin(plugin, { endpoint: `http://127.0.0.1:${server.address().port}` });
  await fork.await();
  const pending = root.tools.get('wechat_messages').execute({ sessionId: 'one' }, {});
  await reached;
  await fork.dispose();
  await assert.rejects(pending);
  assert.deepEqual(root.tools.schemas(), []);
});
