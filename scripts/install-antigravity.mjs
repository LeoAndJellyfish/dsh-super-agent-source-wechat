#!/usr/bin/env node
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BUNDLE_SRC = path.join(ROOT, 'plugins', 'weflow-wechat');
const SCRIPTS_DEST = path.join(BUNDLE_SRC, 'skills', 'weflow-wechat', 'scripts');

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
 * Sync shared WeFlow core files and install the Antigravity plugin bundle cleanly.
 */
export function installAntigravityPlugin({ pluginsDir } = {}) {
  const resolvedPluginsDir = path.resolve(
    pluginsDir || process.env.ANTIGRAVITY_PLUGINS_DIR?.trim() || path.join(os.homedir(), '.gemini', 'config', 'plugins'),
  );
  const targetDir = path.join(resolvedPluginsDir, 'weflow-wechat');

  mkdirSync(SCRIPTS_DEST, { recursive: true });
  for (const sharedFile of ['config.js', 'weflow.js']) {
    copyFileSync(path.join(ROOT, sharedFile), path.join(SCRIPTS_DEST, sharedFile));
  }

  mkdirSync(resolvedPluginsDir, { recursive: true });
  rmSync(targetDir, { recursive: true, force: true });
  cpSync(BUNDLE_SRC, targetDir, { recursive: true });

  const required = [
    'plugin.json',
    'README.md',
    'assets/logo.svg',
    'skills/weflow-wechat/SKILL.md',
    'skills/weflow-wechat/scripts/config.js',
    'skills/weflow-wechat/scripts/weflow.js',
    'skills/weflow-wechat/scripts/token.mjs',
    'skills/weflow-wechat/scripts/weflow-query.mjs',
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
