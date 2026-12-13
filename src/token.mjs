import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Determine the default WeFlow config.json path for the given platform and environment.
 */
export function defaultWeFlowConfigPath({ platform = process.platform, env = process.env, homedir = os.homedir() } = {}) {
  const override = env.WEFLOW_CONFIG_PATH?.trim();
  if (override) return path.resolve(override);
  if (platform === 'win32') {
    const appData = env.APPDATA?.trim() || path.join(homedir, 'AppData', 'Roaming');
    return path.join(appData, 'weflow', 'config.json');
  }
  if (platform === 'darwin') {
    return path.join(homedir, 'Library', 'Application Support', 'weflow', 'config.json');
  }
  const xdgConfig = env.XDG_CONFIG_HOME?.trim() || path.join(homedir, '.config');
  return path.join(xdgConfig, 'weflow', 'config.json');
}

/**
 * Validate that a candidate API token is a non-empty printable ASCII string.
 */
export function isValidToken(value) {
  return typeof value === 'string' && /^[\x21-\x7e]+$/.test(value);
}

/**
 * Read `http_api_token` from WeFlow's local config.json without exposing sibling settings.
 */
export function readWeFlowConfigToken(configPath) {
  if (!configPath || !existsSync(configPath)) return undefined;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const profile = typeof parsed.current_profile === 'string' && parsed.current_profile.trim()
    ? parsed.current_profile.trim()
    : 'default';
  const candidate = parsed.profiles?.[profile]?.http_api_token ?? parsed.http_api_token;
  return isValidToken(candidate) ? candidate : undefined;
}

/**
 * Resolve the WeFlow HTTP token from environment variables first, then WeFlow's config.json.
 */
export function resolveLocalToken(tokenRef = 'WEFLOW_HTTP_TOKEN', options = {}) {
  const env = options.env ?? process.env;
  const envCandidate = env?.[tokenRef];
  if (isValidToken(envCandidate)) {
    return { token: envCandidate, source: 'env' };
  }
  const configPath = options.configPath ?? defaultWeFlowConfigPath({
    platform: options.platform,
    env,
    homedir: options.homedir,
  });
  const configCandidate = readWeFlowConfigToken(configPath);
  if (isValidToken(configCandidate)) {
    return { token: configCandidate, source: 'weflow-config' };
  }
  return { token: undefined, source: null };
}
