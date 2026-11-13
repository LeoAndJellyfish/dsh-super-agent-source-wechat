import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const anchor = pathToFileURL(join(process.env.DSH_INSTALL_DIR, 'resources', 'app.asar', 'dsh', 'package.json')).href;
// Test against the exact SDK shipped with Desktop, using its module identity.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@deepseek-ai/')) return nextResolve(specifier, { ...context, parentURL: anchor });
    return nextResolve(specifier, context);
  },
});
