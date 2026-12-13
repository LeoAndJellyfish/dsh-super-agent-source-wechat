import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync, gunzipSync, inflateRawSync } from 'node:zlib';

const ALLOWED_PLUGIN_FIELDS = new Set([
  'name', 'displayName', 'version', 'description', 'logo',
  'author', 'homepage', 'repository', 'disabled', 'suggestedPrompts',
]);

function collectFiles(dir, prefix = '') {
  const items = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const absPath = join(dir, entry.name);
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      items.push(...collectFiles(absPath, relPath));
    } else if (entry.isFile()) {
      assert.equal(statSync(absPath).isFile(), true);
      items.push({ absPath, relPath });
    }
  }
  return items;
}

/**
 * Create a deterministic PKZIP archive in memory using DEFLATE and UTF-8 entry names.
 */
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  // Deterministic DOS timestamp: 2026-12-13 00:00:00
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (12 << 5) | 13;

  for (const { zipPath, data } of entries) {
    const nameBuf = Buffer.from(zipPath, 'utf8');
    const crc = crc32(data) >>> 0;
    const compressed = deflateRawSync(data);
    const method = 8;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, compressed);
    centralParts.push(central);
    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/**
 * Parse a PKZIP archive buffer back into a map of path -> inflated Buffer.
 */
function readZipEntries(archive) {
  const eocdOffset = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocdOffset >= 0, 'Missing ZIP end-of-central-directory record.');
  const totalEntries = archive.readUInt16LE(eocdOffset + 10);
  const centralSize = archive.readUInt32LE(eocdOffset + 12);
  const centralOffset = archive.readUInt32LE(eocdOffset + 16);
  assert.equal(centralOffset + centralSize, eocdOffset, 'Unexpected central directory bounds.');

  const decoded = new Map();
  let cursor = centralOffset;
  for (let i = 0; i < totalEntries; i++) {
    assert.equal(archive.readUInt32LE(cursor), 0x02014b50, 'Invalid central directory signature.');
    const method = archive.readUInt16LE(cursor + 10);
    const expectedCrc = archive.readUInt32LE(cursor + 16);
    const compSize = archive.readUInt32LE(cursor + 20);
    const uncompSize = archive.readUInt32LE(cursor + 24);
    const nameLen = archive.readUInt16LE(cursor + 28);
    const extraLen = archive.readUInt16LE(cursor + 30);
    const commentLen = archive.readUInt16LE(cursor + 32);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const name = archive.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    assert.equal(archive.readUInt32LE(localOffset), 0x04034b50, `Invalid local header: ${name}`);
    const localNameLen = archive.readUInt16LE(localOffset + 26);
    const localExtraLen = archive.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const rawPayload = archive.subarray(dataStart, dataStart + compSize);
    const plain = method === 0 ? rawPayload : inflateRawSync(rawPayload);
    assert.equal(plain.length, uncompSize, `Size mismatch in ZIP entry: ${name}`);
    assert.equal(crc32(plain) >>> 0, expectedCrc, `CRC mismatch in ZIP entry: ${name}`);
    assert.ok(!decoded.has(name), `Duplicate ZIP entry: ${name}`);
    decoded.set(name, plain);
  }
  return decoded;
}

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
assert.equal(manifest.name, 'weflow-wechat-mcp');
assert.equal(manifest.license, 'MIT');
assert.ok(process.env.npm_execpath, 'Run this check with npm run check:package.');
mkdirSync(join(root, 'dist'), { recursive: true });

// 1. Build and inspect the standalone MCP npm tarball
const result = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--ignore-scripts', '--json', '--pack-destination', 'dist'], {
  cwd: root, encoding: 'utf8', windowsHide: true,
}));
assert.equal(result.length, 1);
assert.equal(result[0].version, manifest.version);
const expected = [
  'LICENSE',
  'README.md',
  'bin/weflow-wechat-mcp.mjs',
  'cordis.patch.yml',
  'locale/en.json',
  'locale/zh.json',
  'package.json',
  'plugins/weflow-wechat/README.md',
  'plugins/weflow-wechat/assets/logo.svg',
  'src/config.mjs',
  'src/mcp-server.mjs',
  'src/token.mjs',
  'src/weflow.mjs',
].sort();
assert.deepEqual(result[0].files.map(file => file.path).sort(), expected);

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
assert.deepEqual([...entries.keys()].sort(), expected.map(p => `package/${p}`).sort());
for (const p of expected) assert.deepEqual(entries.get(`package/${p}`), readFileSync(join(root, p)), `Packed content differs: ${p}`);
assert.equal(JSON.parse(entries.get('package/package.json')).version, manifest.version);

// 2. Validate, pack, and inspect the Antigravity MCP plugin ZIP (staging shared server/ in memory)
const agyRoot = join(root, 'plugins', 'weflow-wechat');
const agyManifest = JSON.parse(readFileSync(join(agyRoot, 'plugin.json'), 'utf8'));
assert.equal(agyManifest.name, 'weflow-wechat');
assert.equal(agyManifest.version, manifest.version);
for (const key of Object.keys(agyManifest)) {
  assert.ok(ALLOWED_PLUGIN_FIELDS.has(key), `Unsupported plugin.json top-level field: ${key}`);
}
assert.ok(typeof agyManifest.logo === 'string' && agyManifest.logo.endsWith('.svg'));
assert.equal(statSync(join(agyRoot, agyManifest.logo)).isFile(), true);

const mcpConfig = JSON.parse(readFileSync(join(agyRoot, 'mcp_config.json'), 'utf8'));
assert.equal(mcpConfig.mcpServers?.['weflow-wechat']?.command, 'node');
assert.deepEqual(mcpConfig.mcpServers?.['weflow-wechat']?.args, ['${PLUGIN_ROOT}/server/bin/weflow-wechat-mcp.mjs']);

const skillMd = readFileSync(join(agyRoot, 'skills', 'weflow-wechat', 'SKILL.md'), 'utf8');
assert.match(skillMd, /^---\r?\n[\s\S]*?\bname:\s*weflow-wechat\b[\s\S]*?\bdescription:\s*\S+/);

const stagedServerEntries = [
  { absPath: join(root, 'package.json'), zipPath: 'weflow-wechat/server/package.json' },
  { absPath: join(root, 'bin', 'weflow-wechat-mcp.mjs'), zipPath: 'weflow-wechat/server/bin/weflow-wechat-mcp.mjs' },
  ...['config.mjs', 'token.mjs', 'weflow.mjs', 'mcp-server.mjs'].map(file => ({
    absPath: join(root, 'src', file),
    zipPath: `weflow-wechat/server/src/${file}`,
  })),
].sort((a, b) => a.zipPath.localeCompare(b.zipPath));

const agyFiles = [
  ...collectFiles(agyRoot, 'weflow-wechat').map(item => ({
    ...item,
    zipPath: item.relPath,
    data: readFileSync(item.absPath),
  })),
  ...stagedServerEntries.map(item => ({
    ...item,
    data: readFileSync(item.absPath),
  })),
].sort((a, b) => a.zipPath.localeCompare(b.zipPath));

const zipFilename = `weflow-wechat-antigravity-${manifest.version}.zip`;
const zipBuf = buildZip(agyFiles);
writeFileSync(join(root, 'dist', zipFilename), zipBuf);

const decodedZip = readZipEntries(readFileSync(join(root, 'dist', zipFilename)));
assert.deepEqual([...decodedZip.keys()].sort(), agyFiles.map(item => item.zipPath).sort());
for (const item of agyFiles) {
  assert.deepEqual(decodedZip.get(item.zipPath), item.data, `ZIP content differs: ${item.zipPath}`);
}

const tgzDigest = createHash('sha256').update(archive).digest('hex');
const zipDigest = createHash('sha256').update(zipBuf).digest('hex');
writeFileSync(join(root, 'dist', 'SHA256SUMS'), `${tgzDigest}  ${filename}\n${zipDigest}  ${zipFilename}\n`);
console.log(`Verified ${filename} (${expected.length} files, ${archive.length} bytes, ${tgzDigest})`);
console.log(`Verified ${zipFilename} (${agyFiles.length} files, ${zipBuf.length} bytes, ${zipDigest})`);
