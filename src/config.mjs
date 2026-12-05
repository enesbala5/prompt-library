import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { adapters, selectAdapters } from './adapters/index.mjs';
import { publicNamesIn } from './core/public-names.mjs';
import { PromptError } from './errors.mjs';

function xdg(env, home, key, parts) {
  return env[key] || join(home, ...parts);
}

function abs(path) {
  if (!path) return undefined;
  return isAbsolute(path) ? path : resolve(path);
}

function only(object, keys, label) {
  if (!object || typeof object !== 'object' || Array.isArray(object)) {
    throw new PromptError(`${label} must be a JSON object.`);
  }
  for (const key of Object.keys(object)) {
    if (!keys.includes(key)) throw new PromptError(`Unknown ${label} field ${key}.`);
  }
}

function configFileExists(path) {
  try {
    // Follow symlinks. Home Manager installs this path as a symlink into the Nix store.
    const stat = statSync(path);
    if (!stat.isFile()) throw new PromptError('Refusing to use a path that is not a regular file.');
    return true;
  } catch (error) {
    if (error instanceof PromptError) throw error;
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function readConfig(path, required) {
  if (!configFileExists(path)) {
    if (required) throw new PromptError('Config file was not found.');
    return {};
  }
  let json;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) throw new PromptError('Invalid config JSON.');
    throw error;
  }
  only(json, ['storage', 'runtime', 'publicDir', 'publicNames', 'adapters'], 'config');
  if (json.storage !== undefined) {
    only(json.storage, ['type', 'path', 'dir', 'identity', 'filename', 'rules', 'agenix'], 'storage');
    if (json.storage.type !== undefined && json.storage.type !== 'file' && json.storage.type !== 'age') {
      throw new PromptError('Storage type must be file or age.');
    }
    for (const key of ['path', 'dir', 'identity', 'filename', 'rules', 'agenix']) {
      if (json.storage[key] !== undefined && typeof json.storage[key] !== 'string') {
        throw new PromptError(`storage.${key} must be a string.`);
      }
    }
  }
  if (json.runtime !== undefined && typeof json.runtime !== 'string') throw new PromptError('runtime must be a string.');
  if (json.publicDir !== undefined && typeof json.publicDir !== 'string') throw new PromptError('publicDir must be a string.');
  if (json.publicNames !== undefined && (!Array.isArray(json.publicNames) || json.publicNames.some(name => typeof name !== 'string'))) {
    throw new PromptError('publicNames must be an array of strings.');
  }
  if (json.adapters !== undefined) {
    only(json.adapters, Object.keys(adapters), 'adapters');
    if (Object.keys(json.adapters).length === 0) throw new PromptError('adapters must include pi, opencode, or both.');
    for (const [id, value] of Object.entries(json.adapters)) {
      only(value, ['destination'], `adapter ${id}`);
      if (value.destination !== undefined && typeof value.destination !== 'string') {
        throw new PromptError(`Invalid adapter ${id}.`);
      }
    }
  }
  return json;
}

export function resolveConfig(flags = {}, env = process.env) {
  const home = env.HOME || homedir();
  const configHome = xdg(env, home, 'XDG_CONFIG_HOME', ['.config']);
  const configPath = abs(flags.config || env.PROMPT_LIBRARY_CONFIG) || join(configHome, 'prompt-library', 'config.json');
  const file = readConfig(configPath, Boolean(flags.config || env.PROMPT_LIBRARY_CONFIG));
  const storageType = flags.storage || env.PROMPT_LIBRARY_STORAGE || file.storage?.type || 'file';
  if (storageType !== 'file' && storageType !== 'age') throw new PromptError('Storage type must be file or age.');

  const pathFlag = flags.path || env.PROMPT_LIBRARY_PATH;
  const dirFlag = flags.dir || env.PROMPT_LIBRARY_DIR;
  if (pathFlag && dirFlag && !flags.storage && !env.PROMPT_LIBRARY_STORAGE && !file.storage?.type) {
    throw new PromptError('Pass --storage file or --storage age.');
  }

  const storage = storageType === 'file'
    ? {
      type: 'file',
      path: abs(pathFlag || file.storage?.path) || join(xdg(env, home, 'XDG_DATA_HOME', ['.local', 'share']), 'prompt-library', 'prompts.json'),
    }
    : {
      type: 'age',
      dir: abs(dirFlag || file.storage?.dir),
      identity: abs(flags.identity || env.PROMPT_LIBRARY_IDENTITY || file.storage?.identity) || join(home, '.ssh', 'id_ed25519'),
      filename: file.storage?.filename || 'prompts.json.age',
      rules: file.storage?.rules || 'agenix-rules.nix',
      agenix: env.PROMPT_LIBRARY_AGENIX || file.storage?.agenix || 'agenix',
    };
  if (storage.type === 'age' && !storage.dir) throw new PromptError('Age storage needs --dir or storage.dir in the config.');

  const runtime = abs(flags.runtime || env.PROMPT_LIBRARY_RUNTIME || file.runtime) || (
    env.XDG_RUNTIME_DIR
      ? join(env.XDG_RUNTIME_DIR, 'prompt-library')
      : join(xdg(env, home, 'XDG_STATE_HOME', ['.local', 'state']), 'prompt-library')
  );
  const publicDir = abs(flags.publicDir || env.PROMPT_LIBRARY_PUBLIC_DIR || file.publicDir);
  return {
    storage,
    runtime,
    adapters: selectAdapters(file.adapters).map(adapter => ({
      ...adapter,
      destination: abs(adapter.destination),
    })),
    publicDir,
    publicNames: [...(file.publicNames ?? []), ...(flags.publicNames ?? []), ...publicNamesIn(publicDir)],
    link: flags.link !== false,
  };
}
