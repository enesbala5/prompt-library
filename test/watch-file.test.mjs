import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { sandbox } from './helpers.mjs';

const watcher = fileURLToPath(new URL('../nix/watch-file.mjs', import.meta.url));

async function waitFor(check) {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await delay(50);
  }
  assert.fail('The watcher did not render the expected version.');
}

test('watches first creation and queues an atomic replacement during render', async t => {
  const dir = sandbox(t);
  const library = join(dir, 'library');
  const file = join(library, 'prompts.json.age');
  const seen = join(dir, 'seen');
  const ready = join(dir, 'ready');
  const render = join(dir, 'render');
  writeFileSync(render, `#!${process.execPath}
const fs = require('node:fs');
const file = ${JSON.stringify(file)};
const value = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
fs.writeFileSync(${JSON.stringify(ready)}, value);
setTimeout(() => fs.appendFileSync(${JSON.stringify(seen)}, value + '\\n'), value === 'first' ? 2200 : 0);
`, { mode: 0o700 });
  const child = spawn(process.execPath, [watcher, file, render]);
  const exited = once(child, 'exit');
  t.after(async () => { child.kill(); await exited; });
  await waitFor(() => existsSync(seen));
  assert.equal(readFileSync(seen, 'utf8'), '\n');

  mkdirSync(library);
  writeFileSync(file, 'first');
  // Wait for the renderer to take its snapshot, then replace the input while it runs.
  const initialRun = () => readFileSync(ready, 'utf8') === 'first';
  await waitFor(initialRun);
  const next = join(library, 'next');
  writeFileSync(next, 'second');
  renameSync(next, file);
  await waitFor(() => readFileSync(seen, 'utf8') === '\nfirst\nsecond\n');
});
