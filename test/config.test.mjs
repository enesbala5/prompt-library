import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { resolveConfig } from '../src/config.mjs';
import { baseEnv, sandbox } from './helpers.mjs';

test('defaults to a plaintext file under XDG data', t => {
  const dir = sandbox(t);
  const config = resolveConfig({}, baseEnv(dir));
  assert.equal(config.storage.type, 'file');
  assert.equal(config.storage.path, join(dir, 'data', 'prompt-library', 'prompts.json'));
  assert.equal(config.runtime, join(dir, 'run', 'prompt-library'));
  assert.deepEqual(config.adapters.map(adapter => adapter.id), ['pi', 'opencode']);
});

test('reads storage and adapter destinations from the config file', t => {
  const dir = sandbox(t);
  const configDir = join(dir, 'config', 'prompt-library');
  mkdirSync(configDir, { recursive: true });
  writeFileSync(join(configDir, 'config.json'), JSON.stringify({
    storage: { type: 'file', path: join(dir, 'library.json') },
    runtime: join(dir, 'runtime'),
    publicNames: ['shared'],
    adapters: { pi: { destination: join(dir, 'pi') } },
  }));
  const config = resolveConfig({ publicNames: ['extra'] }, baseEnv(dir));
  assert.equal(config.storage.path, join(dir, 'library.json'));
  assert.equal(config.runtime, join(dir, 'runtime'));
  assert.deepEqual(config.adapters.map(adapter => adapter.id), ['pi']);
  assert.equal(config.adapters[0].destination, join(dir, 'pi'));
  assert.deepEqual(config.publicNames, ['shared', 'extra']);
});

test('follows a symlink chain to the config file', t => {
  const dir = sandbox(t);
  const configDir = join(dir, 'config', 'prompt-library');
  mkdirSync(configDir, { recursive: true });
  const real = join(dir, 'real-config.json');
  const storeLink = join(dir, 'store-config.json');
  writeFileSync(real, JSON.stringify({
    storage: { type: 'file', path: join(dir, 'library.json') },
  }));
  symlinkSync(real, storeLink);
  symlinkSync(storeLink, join(configDir, 'config.json'));
  const config = resolveConfig({}, baseEnv(dir));
  assert.equal(config.storage.path, join(dir, 'library.json'));
});

test('rejects a config path that is a directory', t => {
  const dir = sandbox(t);
  const configDir = join(dir, 'config', 'prompt-library');
  mkdirSync(join(configDir, 'config.json'), { recursive: true });
  assert.throws(() => resolveConfig({}, baseEnv(dir)), /regular file/);
});

test('age storage requires a directory', t => {
  const dir = sandbox(t);
  assert.throws(() => resolveConfig({ storage: 'age' }, baseEnv(dir)), /--dir/);
});
