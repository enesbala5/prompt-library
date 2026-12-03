import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createAgeStorage } from '../src/storage/age.mjs';
import { run, sandbox } from './helpers.mjs';

function available() {
  const agenix = spawnSync('agenix', ['-h'], { encoding: 'utf8' });
  const keygen = spawnSync('ssh-keygen', ['-h'], { encoding: 'utf8' });
  return agenix.status === 0 && keygen.status !== 127;
}

function identityAt(dir, name) {
  const path = join(dir, name);
  const keygen = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', path], { encoding: 'utf8' });
  assert.equal(keygen.status, 0, keygen.stderr);
  return path;
}

test('round-trips an agenix library with a disposable key', async t => {
  if (!available()) return t.skip('agenix and ssh-keygen are required');
  const dir = sandbox(t);
  const library = join(dir, 'library');
  mkdirSync(library);
  const identity = identityAt(dir, 'identity');
  const publicKey = readFileSync(`${identity}.pub`, 'utf8').trim();
  writeFileSync(join(library, 'agenix-rules.nix'), `{ "prompts.json.age".publicKeys = [ ${JSON.stringify(publicKey)} ]; }\n`);
  const storage = createAgeStorage({ dir: library, identity });
  const marker = 'Synthetic body';
  await storage.transaction({}, entries => { entries.set('fixture-note', { body: `${marker}\n` }); });
  const cipherPath = join(library, 'prompts.json.age');
  const cipher = readFileSync(cipherPath);
  assert.equal(cipher.subarray(0, 21).toString(), 'age-encryption.org/v1');
  assert.equal(cipher.includes(Buffer.from(marker)), false);
  assert.equal(storage.load({}).get('fixture-note').body, `${marker}\n`);
  assert.deepEqual(readdirSync(library).sort(), ['agenix-rules.nix', 'prompts.json.age']);

  const wrong = identityAt(dir, 'wrong');
  const denied = createAgeStorage({ dir: library, identity: wrong });
  assert.throws(() => denied.load({}), /decrypt/);
  assert.deepEqual(readFileSync(cipherPath), cipher);

  const saved = run(dir, ['--storage', 'age', '--dir', library, '--identity', identity, 'set', 'other-note', '--body', 'Second body\n']);
  assert.equal(saved.status, 0, saved.stderr);
  const listed = run(dir, ['--storage', 'age', '--dir', library, '--identity', identity, 'list']);
  assert.equal(listed.stdout, 'fixture-note\nother-note\n');
  const removed = run(dir, ['--storage', 'age', '--dir', library, '--identity', identity, 'remove', 'fixture-note', '--yes']);
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(run(dir, ['--storage', 'age', '--dir', library, '--identity', identity, 'list']).stdout, 'other-note\n');
});
