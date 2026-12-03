import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const script = fileURLToPath(new URL('../bin/prompt-library.mjs', import.meta.url));

export function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'prompt-library-'));
  mkdirSync(join(dir, 'run'), { mode: 0o700 });
  chmodSync(join(dir, 'run'), 0o700);
  mkdirSync(join(dir, 'tmp'), { mode: 0o700 });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function baseEnv(dir) {
  return {
    PATH: process.env.PATH,
    HOME: dir,
    XDG_CONFIG_HOME: join(dir, 'config'),
    XDG_DATA_HOME: join(dir, 'data'),
    XDG_STATE_HOME: join(dir, 'state'),
    XDG_RUNTIME_DIR: join(dir, 'run'),
    TMPDIR: join(dir, 'tmp'),
  };
}

export function run(dir, args, extra = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    env: { ...baseEnv(dir), ...extra.env },
    input: extra.input,
    encoding: 'utf8',
  });
}
