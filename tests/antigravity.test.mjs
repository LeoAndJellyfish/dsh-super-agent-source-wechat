import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { installAntigravityPlugin } from '../scripts/install-antigravity.mjs';
import { defaultWeFlowConfigPath, readWeFlowConfigToken, resolveLocalToken } from '../plugins/weflow-wechat/skills/weflow-wechat/scripts/token.mjs';
import { parseIsoToUnixSeconds } from '../plugins/weflow-wechat/skills/weflow-wechat/scripts/weflow-query.mjs';

const execFileAsync = promisify(execFile);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const QUERY_CLI = path.join(ROOT, 'plugins', 'weflow-wechat', 'skills', 'weflow-wechat', 'scripts', 'weflow-query.mjs');
const SECRET = 'fixture-secret-token-xyz';

function withTempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'weflow-agy-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function runCli(args, { env = {}, stdin } = {}) {
  const { execFile: execRaw } = await import('node:child_process');
  return new Promise(resolve => {
    const child = execRaw(
      process.execPath,
      [QUERY_CLI, ...args],
      {
        cwd: ROOT,
        env: { ...process.env, ...env },
        windowsHide: true,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        resolve({
          exitCode: error && typeof error.code === 'number' ? error.code : 0,
          stdout,
          stderr,
        });
      },
    );
    if (stdin !== undefined) {
      child.stdin.end(stdin, 'utf8');
    } else {
      child.stdin.end();
    }
  });
}

async function mockWeFlowServer(t, handler) {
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

test('defaultWeFlowConfigPath resolves Windows, macOS, Linux and WEFLOW_CONFIG_PATH override', () => {
  assert.equal(
    defaultWeFlowConfigPath({ platform: 'win32', env: { APPDATA: 'C:\\Users\\Alice\\AppData\\Roaming' }, homedir: 'C:\\Users\\Alice' }),
    path.join('C:\\Users\\Alice\\AppData\\Roaming', 'weflow', 'config.json'),
  );
  assert.equal(
    defaultWeFlowConfigPath({ platform: 'darwin', env: {}, homedir: '/Users/alice' }),
    path.join('/Users/alice', 'Library', 'Application Support', 'weflow', 'config.json'),
  );
  assert.equal(
    defaultWeFlowConfigPath({ platform: 'linux', env: { XDG_CONFIG_HOME: '/home/alice/.cfg' }, homedir: '/home/alice' }),
    path.join('/home/alice/.cfg', 'weflow', 'config.json'),
  );
  assert.equal(
    defaultWeFlowConfigPath({ platform: 'linux', env: { WEFLOW_CONFIG_PATH: '/custom/weflow.json' }, homedir: '/home/alice' }),
    path.resolve('/custom/weflow.json'),
  );
});

test('resolveLocalToken prioritizes env over WeFlow config.json profiles and ignores invalid values', t => {
  const dir = withTempDir(t);
  const cfgPath = path.join(dir, 'config.json');
  writeFileSync(cfgPath, JSON.stringify({
    current_profile: 'work',
    http_api_token: 'top-fallback-token',
    profiles: {
      default: { http_api_token: 'default-token' },
      work: { http_api_token: 'profile-work-token', decrypt_key: 'never-expose' },
    },
  }));

  assert.equal(readWeFlowConfigToken(cfgPath), 'profile-work-token');
  assert.deepEqual(
    resolveLocalToken('WEFLOW_HTTP_TOKEN', { env: {}, configPath: cfgPath }),
    { token: 'profile-work-token', source: 'weflow-config' },
  );
  assert.deepEqual(
    resolveLocalToken('WEFLOW_HTTP_TOKEN', { env: { WEFLOW_HTTP_TOKEN: 'env-token' }, configPath: cfgPath }),
    { token: 'env-token', source: 'env' },
  );

  writeFileSync(cfgPath, '{invalid json');
  assert.deepEqual(
    resolveLocalToken('WEFLOW_HTTP_TOKEN', { env: { WEFLOW_HTTP_TOKEN: 'bad token space' }, configPath: cfgPath }),
    { token: undefined, source: null },
  );
});

test('parseIsoToUnixSeconds converts YYYY-MM-DD start/end bounds and ISO timestamps accurately', () => {
  const startExpected = Math.floor(new Date(2026, 10, 1, 0, 0, 0).getTime() / 1000);
  const endExpected = Math.floor(new Date(2026, 10, 1, 23, 59, 59).getTime() / 1000);
  assert.equal(parseIsoToUnixSeconds('2026-11-01', 'start'), startExpected);
  assert.equal(parseIsoToUnixSeconds('2026-11-01', 'end'), endExpected);
  assert.equal(parseIsoToUnixSeconds('2026-11-01T12:00:00Z', 'since'), 1793534400);
  assert.throws(() => parseIsoToUnixSeconds('2026-02-30', 'start'));
  assert.throws(() => parseIsoToUnixSeconds('not-a-date', 'end'));
});

test('weflow-query CLI supports status, sessions, messages, search, UTF-8 stdin and hides secrets', async t => {
  const dir = withTempDir(t);
  const cfgPath = path.join(dir, 'weflow.json');
  writeFileSync(cfgPath, JSON.stringify({
    current_profile: 'default',
    profiles: { default: { http_api_token: SECRET } },
  }));

  const { endpoint, calls } = await mockWeFlowServer(t, (url, res) => {
    if (url.pathname === '/api/chat/sessions') {
      res.end(JSON.stringify({
        success: true,
        data: [{ username: 'group@chatroom', displayName: '组织部通知群', sortTimestamp: 1794300000 }],
      }));
      return;
    }
    if (url.pathname === '/api/chat/messages') {
      res.end('{"success":true,"data":[{"localId":9223372036854775807,"sortSeq":9223372036854775806,"serverId":"18446744073709551615","parsedContent":"通知正文","messageKey":"msg_1","_cursor":"cur_1"}]}');
      return;
    }
    if (url.pathname === '/api/chat/search') {
      assert.equal(url.searchParams.get('keyword'), '100% & 通知');
      res.end(JSON.stringify({
        success: true,
        data: [{ localId: 2, serverId: '42', parsedContent: '100% & 通知', messageKey: 'msg_2', _cursor: 'cur_2' }],
      }));
    }
  });

  const cleanEnv = { WEFLOW_HTTP_TOKEN: '', WEFLOW_CONFIG_PATH: cfgPath };

  const statusRun = await runCli(['status', '--endpoint', endpoint], { env: cleanEnv });
  assert.equal(statusRun.exitCode, 0);
  assert.equal(statusRun.stdout.includes(SECRET), false);
  const statusJson = JSON.parse(statusRun.stdout);
  assert.deepEqual(statusJson, {
    ok: true,
    reachable: true,
    version: '6.0.0',
    apiVersion: '2',
    endpoint,
    tokenRef: 'WEFLOW_HTTP_TOKEN',
    tokenAvailable: true,
    tokenSource: 'weflow-config',
  });

  const sessionsRun = await runCli(['sessions', '--endpoint', endpoint, '--keyword', '组织部'], { env: cleanEnv });
  assert.equal(sessionsRun.exitCode, 0);
  const sessionsJson = JSON.parse(sessionsRun.stdout);
  assert.equal(sessionsJson.sessions[0].username, 'group@chatroom');
  assert.equal(calls.at(-1).auth, `Bearer ${SECRET}`);

  const msgRun = await runCli(['messages', '--endpoint', endpoint, '--session-id', 'group@chatroom', '--since-iso', '2026-11-10'], { env: cleanEnv });
  assert.equal(msgRun.exitCode, 0);
  const msgJson = JSON.parse(msgRun.stdout);
  assert.equal(msgJson.messages[0].localId, '9223372036854775807');
  assert.equal(msgJson.messages[0].serverId, '18446744073709551615');

  const stdinSearch = await runCli(['search', '--endpoint', endpoint, '--stdin'], {
    env: cleanEnv,
    stdin: JSON.stringify({ sessionId: 'group@chatroom', keyword: '100% & 通知', startIso: '2026-11-01', endIso: '2026-12-08', limit: 10 }),
  });
  assert.equal(stdinSearch.exitCode, 0);
  const searchJson = JSON.parse(stdinSearch.stdout);
  assert.equal(searchJson.messages[0].parsedContent, '100% & 通知');

  const b64Search = await runCli([
    'search', '--endpoint', endpoint, '--session-id', 'group@chatroom',
    '--keyword-base64', Buffer.from('100% & 通知', 'utf8').toString('base64'),
  ], { env: cleanEnv });
  assert.equal(b64Search.exitCode, 0);
});

test('weflow-query CLI fails cleanly without exposing tokens on missing token or HTTP errors', async t => {
  const dir = withTempDir(t);
  const emptyCfg = path.join(dir, 'missing.json');
  const { endpoint } = await mockWeFlowServer(t, (_url, res) => {
    res.writeHead(401);
    res.end(SECRET);
  });

  const missingRun = await runCli(['sessions', '--endpoint', endpoint], {
    env: { WEFLOW_HTTP_TOKEN: '', WEFLOW_CONFIG_PATH: emptyCfg },
  });
  assert.equal(missingRun.exitCode, 1);
  assert.equal(JSON.parse(missingRun.stdout).ok, false);
  assert.match(JSON.parse(missingRun.stdout).error, /WEFLOW_HTTP_TOKEN/);

  const unauthRun = await runCli(['sessions', '--endpoint', endpoint], {
    env: { WEFLOW_HTTP_TOKEN: SECRET, WEFLOW_CONFIG_PATH: emptyCfg },
  });
  assert.equal(unauthRun.exitCode, 1);
  assert.equal(unauthRun.stdout.includes(SECRET), false);
  assert.match(JSON.parse(unauthRun.stdout).error, /拒绝访问/);
});

test('installAntigravityPlugin installs a standalone bundle that executes outside the repository', async t => {
  const tempPlugins = withTempDir(t);
  const res = installAntigravityPlugin({ pluginsDir: tempPlugins });
  assert.equal(res.ok, true);

  const installedManifest = JSON.parse(readFileSync(path.join(res.targetDir, 'plugin.json'), 'utf8'));
  assert.equal(installedManifest.name, 'weflow-wechat');

  const installedCli = path.join(res.targetDir, 'skills', 'weflow-wechat', 'scripts', 'weflow-query.mjs');
  const { stdout } = await execFileAsync(process.execPath, [installedCli, '--help'], {
    cwd: tempPlugins,
    windowsHide: true,
    encoding: 'utf8',
  });
  const helpJson = JSON.parse(stdout);
  assert.equal(helpJson.ok, true);
  assert.deepEqual(helpJson.subcommands, ['status', 'sessions', 'messages', 'search']);
});
