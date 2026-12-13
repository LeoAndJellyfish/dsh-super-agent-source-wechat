#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { DEFAULT_ENDPOINT } from '../src/config.mjs';
import { runStdioServer } from '../src/mcp-server.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function parseArgs(argv) {
  const config = {};
  if (process.env.WEFLOW_ENDPOINT?.trim()) config.endpoint = process.env.WEFLOW_ENDPOINT.trim();
  if (process.env.WEFLOW_TOKEN_REF?.trim()) config.tokenRef = process.env.WEFLOW_TOKEN_REF.trim();
  if (process.env.WEFLOW_TIMEOUT_MS?.trim()) {
    const num = Number(process.env.WEFLOW_TIMEOUT_MS.trim());
    if (!Number.isInteger(num)) throw new Error('WEFLOW_TIMEOUT_MS 须为整数。');
    config.timeoutMs = num;
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      return { help: true, config };
    }
    if (arg === '-v' || arg === '--version') {
      return { version: true, config };
    }
    if (arg === '--endpoint') {
      if (++i >= argv.length) throw new Error('Missing value for --endpoint');
      config.endpoint = argv[i];
    } else if (arg === '--token-ref') {
      if (++i >= argv.length) throw new Error('Missing value for --token-ref');
      config.tokenRef = argv[i];
    } else if (arg === '--timeout-ms') {
      if (++i >= argv.length) throw new Error('Missing value for --timeout-ms');
      const num = Number(argv[i]);
      if (!Number.isInteger(num)) throw new Error('--timeout-ms 须为整数。');
      config.timeoutMs = num;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return { help: false, version: false, config };
}

let parsed;
try {
  parsed = parseArgs(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

if (parsed.help) {
  process.stdout.write(`${JSON.stringify({
    ok: true,
    name: pkg.name,
    version: pkg.version,
    transport: 'stdio',
    defaults: { endpoint: DEFAULT_ENDPOINT, tokenRef: 'WEFLOW_HTTP_TOKEN', timeoutMs: 15000 },
    options: ['--endpoint <url>', '--token-ref <name>', '--timeout-ms <int>', '--version', '--help'],
  }, null, 2)}\n`);
  process.exit(0);
}

if (parsed.version) {
  process.stdout.write(`${pkg.version}\n`);
  process.exit(0);
}

const server = runStdioServer({ config: parsed.config, version: pkg.version });
process.once('SIGINT', () => server.shutdown());
process.once('SIGTERM', () => server.shutdown());
