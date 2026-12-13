import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { installAntigravityPlugin } from '../scripts/install-antigravity.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SECRET = 'agy-staged-secret-token';

test('installAntigravityPlugin stages a standalone MCP plugin bundle that executes outside the repository', async () => {
  const tempPlugins = mkdtempSync(path.join(os.tmpdir(), 'weflow-agy-test-'));
  let server;
  let child;
  let rl;

  try {
    const res = installAntigravityPlugin({ pluginsDir: tempPlugins });
    assert.equal(res.ok, true);

    const installedManifest = JSON.parse(readFileSync(path.join(res.targetDir, 'plugin.json'), 'utf8'));
    assert.equal(installedManifest.name, 'weflow-wechat');

    // Legacy CLI script copies must no longer be present inside the plugin directory
    assert.equal(existsSync(path.join(res.targetDir, 'skills', 'weflow-wechat', 'scripts')), false);

    const mcpConfig = JSON.parse(readFileSync(path.join(res.targetDir, 'mcp_config.json'), 'utf8'));
    const entrySpec = mcpConfig.mcpServers['weflow-wechat'];
    assert.equal(entrySpec.command, 'node');
    assert.deepEqual(entrySpec.args, ['${PLUGIN_ROOT}/server/bin/weflow-wechat-mcp.mjs']);

    const resolvedBin = entrySpec.args[0].replace('${PLUGIN_ROOT}', res.targetDir);
    assert.equal(existsSync(resolvedBin), true);

    const cfgPath = path.join(tempPlugins, 'weflow-config.json');
    writeFileSync(cfgPath, JSON.stringify({
      current_profile: 'default',
      profiles: { default: { http_api_token: SECRET } },
    }));

    server = createServer((req, resHttp) => {
      resHttp.setHeader('Content-Type', 'application/json');
      if (req.url === '/health') {
        resHttp.end(JSON.stringify({ status: 'ok', apiVersion: '2', version: '6.0.0' }));
        return;
      }
      resHttp.end(JSON.stringify({ success: true, data: [] }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const endpoint = `http://127.0.0.1:${server.address().port}`;
    child = spawn(entrySpec.command, [resolvedBin, '--endpoint', endpoint], {
      cwd: tempPlugins,
      env: { ...process.env, WEFLOW_HTTP_TOKEN: '', WEFLOW_CONFIG_PATH: cfgPath },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const lines = [];
    rl.on('line', line => lines.push(JSON.parse(line)));

    child.stdin.write(`${JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'agy', version: '1.0' } },
    })}\n`);
    child.stdin.write(`${JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'wechat_status', arguments: {} },
    })}\n`);

    const deadline = Date.now() + 5000;
    while (lines.length < 2 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(lines.length, 2);
    assert.equal(lines[0].result.serverInfo.name, 'weflow-wechat-mcp');
    const status = JSON.parse(lines[1].result.content[0].text);
    assert.deepEqual(status, {
      reachable: true,
      version: '6.0.0',
      apiVersion: '2',
      tokenAvailable: true,
      tokenSource: 'weflow-config',
    });
  } finally {
    rl?.close();
    if (child && !child.killed && child.exitCode === null) {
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
    if (server) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    rmSync(tempPlugins, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('source repository does not duplicate shared core files inside plugins/', () => {
  assert.equal(existsSync(path.join(ROOT, 'plugins', 'weflow-wechat', 'server')), false);
  assert.equal(existsSync(path.join(ROOT, 'plugins', 'weflow-wechat', 'skills', 'weflow-wechat', 'scripts')), false);
});
