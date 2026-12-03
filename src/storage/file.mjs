import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseLibrary, serializeLibrary } from '../core/library.mjs';
import { PromptError } from '../errors.mjs';
import { withLock } from '../lock.mjs';
import { fileExists, readPrivateFile, sameBytes } from './files.mjs';

export function createFileStorage(path) {
  const dir = dirname(path);
  const lockPath = join(dir, '.prompt-library.lock');
  const read = context => {
    const raw = readPrivateFile(path);
    return raw ? parseLibrary(raw, context) : new Map();
  };
  const write = (entries, context) => {
    const data = serializeLibrary(entries);
    parseLibrary(data, context);
    const before = readPrivateFile(path);
    const tmp = join(dir, `.${randomBytes(8).toString('hex')}.tmp`);
    try {
      writeFileSync(tmp, data, { mode: 0o600, flag: 'wx' });
      chmodSync(tmp, 0o600);
      if (!sameBytes(before, readPrivateFile(path))) throw new PromptError('The library changed while saving; retry.');
      renameSync(tmp, path);
      chmodSync(path, 0o600);
    } finally {
      rmSync(tmp, { force: true });
    }
  };
  return {
    kind: 'file',
    exists: () => fileExists(path),
    load: context => read(context),
    async transaction(context, mutate) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        chmodSync(dir, 0o700);
      }
      await withLock(lockPath, async () => {
        const entries = read(context);
        if (await mutate(entries) === false) return;
        write(entries, context);
      });
    },
  };
}
