import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, readlinkSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { selectAdapters } from '../src/adapters/index.mjs';
import { parseLibrary } from '../src/core/library.mjs';
import { linkDestinations, publish } from '../src/core/publish.mjs';
import { sandbox } from './helpers.mjs';

const fixture = JSON.stringify({ 'fixture-note': { description: 'Synthetic template', body: 'Synthetic test marker\n' } });

test('publishes both adapters and prunes the previous generation', async t => {
  const runtime = join(sandbox(t), 'runtime');
  const adapters = selectAdapters();
  await publish(parseLibrary(fixture), runtime, adapters);
  const previous = readlinkSync(join(runtime, 'current'));
  for (const harness of ['pi', 'opencode']) {
    const path = join(runtime, 'current', harness, 'fixture-note.md');
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.match(readFileSync(path, 'utf8'), /Synthetic test marker/);
    assert.match(readFileSync(path, 'utf8'), /"Synthetic template"/);
  }
  await publish(parseLibrary('{}'), runtime, adapters);
  assert.notEqual(readlinkSync(join(runtime, 'current')), previous);
  assert.deepEqual(readdirSync(join(runtime, 'current', 'pi')), []);
  const names = readdirSync(runtime).filter(name => !name.startsWith('.')).sort();
  assert.deepEqual(names, ['current', readlinkSync(join(runtime, 'current'))].sort());
});

test('refuses an unmanaged current link and keeps it', async t => {
  const dir = sandbox(t);
  symlinkSync('/unmanaged', join(dir, 'current'));
  await assert.rejects(() => publish(parseLibrary(fixture), dir, selectAdapters()), /unmanaged/);
  assert.equal(readlinkSync(join(dir, 'current')), '/unmanaged');
});

test('a failed adapter leaves the previous generation', async t => {
  const dir = sandbox(t);
  await publish(parseLibrary(fixture), dir, selectAdapters());
  const good = readlinkSync(join(dir, 'current'));
  const broken = [{ id: 'pi', filename: name => `${name}.md`, render() { throw new Error('boom'); } }];
  await assert.rejects(() => publish(parseLibrary(fixture), dir, broken), /boom/);
  assert.equal(readlinkSync(join(dir, 'current')), good);
  assert.equal(readdirSync(dir).filter(name => name.startsWith('gen-')).length, 1);
});

test('tightens a loose runtime directory and links destinations once', async t => {
  const dir = sandbox(t);
  const runtime = join(dir, 'runtime');
  mkdirSync(runtime);
  chmodSync(runtime, 0o755);
  const dest = join(dir, 'out', 'pi');
  const adapters = selectAdapters({ pi: { destination: dest }, opencode: { destination: join(dir, 'out', 'opencode') } });
  await publish(parseLibrary(fixture), runtime, adapters);
  assert.equal(statSync(runtime).mode & 0o077, 0);
  linkDestinations(runtime, adapters);
  assert.equal(readlinkSync(dest), resolve(runtime, 'current', 'pi'));
  linkDestinations(runtime, adapters);
  const occupied = join(dir, 'occupied');
  mkdirSync(occupied);
  assert.throws(
    () => linkDestinations(runtime, selectAdapters({ pi: { destination: occupied } })),
    /not a symlink/,
  );
});
