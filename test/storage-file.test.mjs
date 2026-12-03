import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createFileStorage } from '../src/storage/file.mjs';
import { sandbox } from './helpers.mjs';

test('round-trips plaintext and creates a private file', async t => {
  const dir = sandbox(t);
  const path = join(dir, 'library', 'prompts.json');
  const storage = createFileStorage(path);
  assert.equal(storage.exists(), false);
  assert.equal(storage.load({}).size, 0);
  await storage.transaction({}, entries => {
    entries.set('review-diff', { description: 'Short', body: 'Body\n' });
  });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(join(dir, 'library')).mode & 0o777, 0o700);
  assert.deepEqual(storage.load({}).get('review-diff'), { description: 'Short', body: 'Body\n' });
  await storage.transaction({}, entries => {
    entries.set('other', { body: 'Second\n' });
    entries.get('review-diff').body = 'Updated\n';
  });
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(Object.keys(saved), ['other', 'review-diff']);
  assert.equal(saved['review-diff'].body, 'Updated\n');
});

test('refuses a symlink library path', async t => {
  const dir = sandbox(t);
  const real = join(dir, 'real.json');
  const link = join(dir, 'link.json');
  writeFileSync(real, '{}\n');
  symlinkSync(real, link);
  const storage = createFileStorage(link);
  await assert.rejects(() => storage.transaction({}, () => {}), /regular file/);
});

test('leaves the previous file in place when the new record is invalid', async t => {
  const dir = sandbox(t);
  const path = join(dir, 'prompts.json');
  mkdirSync(join(dir, 'unused'));
  const storage = createFileStorage(path);
  await storage.transaction({}, entries => { entries.set('review-diff', { body: 'Body\n' }); });
  const before = readFileSync(path);
  await assert.rejects(() => storage.transaction({}, entries => { entries.set('review-diff', { body: ' ' }); }), /nonempty/);
  assert.deepEqual(readFileSync(path), before);
});
