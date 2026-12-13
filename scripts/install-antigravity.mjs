#!/usr/bin/env node
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BUNDLE_SRC = path.join(ROOT, 'plugins', 'weflow-wechat');

function parseArgs(argv) {
  let pluginsDir = process.env.ANTIGRAVITY_PLUGINS_DIR?.trim() || path.join(os.homedir(), '.gemini', 'config', 'plugins');
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--plugins-dir') {
      if (i + 1 >= argv.length) throw new Error('Missing value for --plugins-dir');
      pluginsDir = argv[++i];
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${JSON.stringify({ ok: true, usage: 'install-antigravity.mjs [--plugins-dir <path>]' })}\n`);
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return { pluginsDir: path.resolve(pluginsDir) };
}

/**
 * Install the Antigravity MCP plugin cleanly by staging the shared MCP server inside `targetDir/server/`.
 */
export function installAntigravityPlugin({ pluginsDir } = {}) {
  const resolvedPluginsDir = path.resolve(
    pluginsDir || process.env.ANTIGRAVITY_PLUGINS_DIR?.trim() || path.join(os.homedir(), '.gemini', 'config', 'plugins'),
  );
  const targetDir = path.join(resolvedPluginsDir, 'weflow-wechat');
  const serverDir = path.join(targetDir, 'server');

  mkdirSync(resolvedPluginsDir, { recursive: true });
  rmSync(targetDir, { recursive: true, force: true });
  cpSync(BUNDLE_SRC, targetDir, { recursive: true });

  mkdirSync(path.join(serverDir, 'bin'), { recursive: true });
  mkdirSync(path.join(serverDir, 'src'), { recursive: true });
  copyFileSync(path.join(ROOT, 'package.json'), path.join(serverDir, 'package.json'));
  copyFileSync(path.join(ROOT, 'bin', 'weflow-wechat-mcp.mjs'), path.join(serverDir, 'bin', 'weflow-wechat-mcp.mjs'));
  for (const srcFile of ['config.mjs', 'token.mjs', 'weflow.mjs', 'mcp-server.mjs']) {
    copyFileSync(path.join(ROOT, 'src', srcFile), path.join(serverDir, 'src', srcFile));
  }

  const required = [
    'plugin.json',
    'mcp_config.json',
    'README.md',
    'assets/logo.svg',
    'skills/weflow-wechat/SKILL.md',
    'server/package.json',
    'server/bin/weflow-wechat-mcp.mjs',
    'server/src/config.mjs',
    'server/src/token.mjs',
    'server/src/weflow.mjs',
    'server/src/mcp-server.mjs',
  ];
  for (const rel of required) {
    if (!existsSync(path.join(targetDir, rel))) {
      throw new Error(`Installed plugin missing expected file: ${rel}`);
    }
  }
  return { ok: true, plugin: 'weflow-wechat', targetDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  const result = installAntigravityPlugin(opts);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
