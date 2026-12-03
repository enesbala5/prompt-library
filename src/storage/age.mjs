import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseLibrary, serializeLibrary } from '../core/library.mjs';
import { MAX_LIBRARY_BYTES } from '../core/names.mjs';
import { PromptError } from '../errors.mjs';
import { withLock } from '../lock.mjs';
import { fileExists, readPrivateFile, sameBytes } from './files.mjs';

function safeName(value, label) {
  if (typeof value !== 'string' || !value || value.includes('/') || value.includes('\\') || value.includes('..')) {
    throw new PromptError(`Invalid ${label}.`);
  }
}

function runAgenix(bin, args, { cwd, input, tmpdir, rules }) {
  const result = spawnSync(bin, args, {
    cwd,
    input,
    env: { ...process.env, AGENIX_RULES: rules, TMPDIR: tmpdir },
    maxBuffer: MAX_LIBRARY_BYTES + 65536,
  });
  if (result.error) {
    if (result.error.code === 'ENOENT') throw new PromptError('agenix was not found on PATH.');
    throw result.error;
  }
  if (result.status !== 0) {
    const decrypting = args[0] === '-d' || args[0] === '--decrypt';
    throw new PromptError(decrypting
      ? 'Could not decrypt the library; check the identity and recipients.'
      : 'Could not encrypt the library; check the recipient rules.');
  }
  return result.stdout ?? Buffer.alloc(0);
}

export function createAgeStorage({
  dir,
  identity,
  filename = 'prompts.json.age',
  rules = 'agenix-rules.nix',
  agenix = 'agenix',
}) {
  safeName(filename, 'age filename');
  safeName(rules, 'rules filename');
  const ciphertext = join(dir, filename);
  const rulesPath = join(dir, rules);
  const lockPath = join(dir, '.prompt-library.lock');

  const requireKeys = () => {
    if (!fileExists(identity)) throw new PromptError('Age identity file was not found.');
    if (!fileExists(rulesPath)) throw new PromptError('Rules file was not found in the storage directory.');
  };

  const decrypt = (cwd, rulesFile, tmpdir) => runAgenix(agenix, ['-d', filename, '-i', identity], {
    cwd,
    rules: rulesFile,
    tmpdir,
  });

  const read = context => {
    if (!fileExists(ciphertext)) return new Map();
    requireKeys();
    return parseLibrary(decrypt(dir, rulesPath, dir), context);
  };

  const write = (entries, context) => {
    requireKeys();
    const data = serializeLibrary(entries);
    parseLibrary(data, context);
    const before = readPrivateFile(ciphertext);
    let stage;
    try {
      stage = mkdtempSync(join(dir, '.prompt-library-'));
      chmodSync(stage, 0o700);
      const stagedRules = join(stage, rules);
      copyFileSync(rulesPath, stagedRules);
      chmodSync(stagedRules, 0o600);
      runAgenix(agenix, ['-e', filename, '-i', identity], {
        cwd: stage,
        input: data,
        rules: stagedRules,
        tmpdir: stage,
      });
      const roundTrip = runAgenix(agenix, ['-d', filename, '-i', identity], {
        cwd: stage,
        rules: stagedRules,
        tmpdir: stage,
      });
      if (roundTrip.toString() !== data) throw new PromptError('Could not verify the new ciphertext.');
      if (!sameBytes(before, readPrivateFile(ciphertext))) {
        throw new PromptError('The encrypted file changed while saving; retry.');
      }
      const staged = join(stage, filename);
      chmodSync(staged, 0o600);
      // Same-filesystem rename so a crash cannot truncate the previous library.
      renameSync(staged, ciphertext);
    } finally {
      if (stage) rmSync(stage, { recursive: true, force: true });
    }
  };

  return {
    kind: 'age',
    exists: () => fileExists(ciphertext),
    load: context => read(context),
    async transaction(context, mutate) {
      await withLock(lockPath, async () => {
        const entries = read(context);
        if (await mutate(entries) === false) return;
        write(entries, context);
      });
    },
  };
}
