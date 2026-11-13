import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const installation = process.env.DSH_INSTALL_DIR ?? join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DeepSeek Harness');
const executable = join(installation, 'DeepSeek Harness.exe');
if (!existsSync(executable)) throw new Error('请通过 DSH_INSTALL_DIR 指定 DSH Desktop 安装目录。');
const result = spawnSync(executable, ['--test', '--import', './scripts/dsh-host.mjs', './tests/dsh-host.test.mjs'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_INSTALL_DIR: installation },
  windowsHide: true,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
