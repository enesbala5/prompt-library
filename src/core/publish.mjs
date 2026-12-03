import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync,
  readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { PromptError } from '../errors.mjs';
import { withLock } from '../lock.mjs';

const generationName = /^gen-[A-Za-z0-9]+$/;
const adapterId = /^[a-z][a-z0-9-]*$/;

export function prepareRuntime(runtime) {
  mkdirSync(runtime, { recursive: true, mode: 0o700 });
  const stat = lstatSync(runtime);
  if (!stat.isDirectory() || stat.uid !== process.getuid()) {
    throw new PromptError('Refusing to publish into a non-private runtime directory.');
  }
  if (stat.mode & 0o077) chmodSync(runtime, 0o700);
  const after = lstatSync(runtime);
  if (!after.isDirectory() || after.uid !== process.getuid() || (after.mode & 0o077)) {
    throw new PromptError('Refusing to publish into a non-private runtime directory.');
  }
}

function assertManaged(current) {
  let target;
  try {
    target = readlinkSync(current);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    if (error.code === 'EINVAL') throw new PromptError('Refusing to replace an unmanaged current link.');
    throw error;
  }
  if (!generationName.test(target)) throw new PromptError('Refusing to replace an unmanaged current link.');
}

export async function publish(entries, runtime, adapters) {
  if (!adapters?.length) throw new PromptError('At least one adapter is required.');
  const ids = new Set();
  for (const adapter of adapters) {
    if (!adapterId.test(adapter.id) || ids.has(adapter.id)) throw new PromptError('Invalid adapter id.');
    ids.add(adapter.id);
  }
  prepareRuntime(runtime);
  await withLock(join(runtime, '.publish.lock'), () => publishGeneration(entries, runtime, adapters));
}

function publishGeneration(entries, runtime, adapters) {
  const current = join(runtime, 'current');
  assertManaged(current);
  const generation = mkdtempSync(join(runtime, 'gen-'));
  chmodSync(generation, 0o700);
  const tempLink = join(runtime, `.${basename(generation)}-link`);
  let installed = false;
  try {
    for (const adapter of adapters) {
      const dir = join(generation, adapter.id);
      mkdirSync(dir, { mode: 0o700 });
      chmodSync(dir, 0o700);
      for (const [name, entry] of entries) {
        const file = join(dir, adapter.filename(name));
        writeFileSync(file, adapter.render(name, entry), { mode: 0o600, flag: 'wx' });
        chmodSync(file, 0o600);
      }
    }
    symlinkSync(basename(generation), tempLink);
    renameSync(tempLink, current);
    installed = true;
  } finally {
    if (!installed) {
      rmSync(tempLink, { force: true });
      rmSync(generation, { recursive: true, force: true });
    }
  }
  for (const old of readdirSync(runtime)) {
    if (generationName.test(old) && old !== basename(generation)) {
      rmSync(join(runtime, old), { recursive: true, force: true });
    }
  }
}

export function linkDestinations(runtime, adapters) {
  const runtimeRoot = resolve(runtime);
  if (!existsSync(join(runtime, 'current'))) throw new PromptError('Render current link is missing.');
  for (const adapter of adapters) {
    if (!adapter.destination) continue;
    const target = resolve(runtime, 'current', adapter.id);
    const dest = resolve(adapter.destination);
    if (dest === runtimeRoot || dest.startsWith(`${runtimeRoot}${sep}`)) {
      throw new PromptError('Adapter destination must be outside the runtime directory.');
    }
    if (!existsSync(target)) throw new PromptError('Rendered adapter directory is missing.');
    let existing;
    try {
      existing = readlinkSync(dest);
    } catch (error) {
      if (error.code === 'ENOENT') {
        mkdirSync(dirname(dest), { recursive: true });
        symlinkSync(target, dest);
        continue;
      }
      if (error.code === 'EINVAL') throw new PromptError(`Refusing to replace ${dest}; it is not a symlink.`);
      throw error;
    }
    const existingAbs = existing.startsWith(sep) ? existing : resolve(dirname(dest), existing);
    if (existingAbs !== target) throw new PromptError(`Refusing to replace ${dest}; it points elsewhere.`);
  }
}
