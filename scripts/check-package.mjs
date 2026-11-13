import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
assert.equal(manifest.name, 'dsh-super-agent-source-wechat');
assert.equal(manifest.license, 'MIT');
assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
assert.ok(process.env.npm_execpath, 'Run this check with npm run check:package.');
mkdirSync(join(root, 'dist'), { recursive: true });
const result = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--ignore-scripts', '--json', '--pack-destination', 'dist'], {
  cwd: root, encoding: 'utf8', windowsHide: true,
}));
assert.equal(result.length, 1);
assert.equal(result[0].version, manifest.version);
const expected = ['LICENSE', 'README.md', 'config.js', 'cordis.patch.yml', 'icon.svg', 'index.js', 'locale/en.json', 'locale/zh.json', 'package.json', 'weflow.js'].sort();
assert.deepEqual(result[0].files.map(file => file.path).sort(), expected);

// Inspect the actual tarball bytes, including the DSH entry and all exported resources.
const filename = result[0].filename;
assert.equal(filename, `${manifest.name}-${manifest.version}.tgz`);
const archive = readFileSync(join(root, 'dist', filename));
const tar = gunzipSync(archive);
const entries = new Map();
for (let offset = 0; offset + 512 <= tar.length;) {
  const header = tar.subarray(offset, offset + 512);
  if (header.every(byte => byte === 0)) break;
  const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
  const size = Number.parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim(), 8);
  assert.ok(Number.isSafeInteger(size) && size >= 0);
  assert.equal(header[156], 48, `Expected a regular file: ${name}`);
  assert.ok(!entries.has(name), `Duplicate tar entry: ${name}`);
  entries.set(name, tar.subarray(offset + 512, offset + 512 + size));
  offset += 512 + Math.ceil(size / 512) * 512;
}
assert.deepEqual([...entries.keys()].sort(), expected.map(path => `package/${path}`).sort());
for (const path of expected) assert.deepEqual(entries.get(`package/${path}`), readFileSync(join(root, path)), `Packed content differs: ${path}`);
assert.equal(JSON.parse(entries.get('package/package.json')).version, manifest.version);
const digest = createHash('sha256').update(archive).digest('hex');
writeFileSync(join(root, 'dist', 'SHA256SUMS'), `${digest}  ${filename}\n`);
console.log(`Verified ${filename}: ${expected.length} files, ${archive.length} bytes, SHA-256 ${digest}`);
