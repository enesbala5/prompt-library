import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { run, sandbox } from './helpers.mjs';

function library(dir) {
  return join(dir, 'prompts.json');
}

test('prints help without host-specific rebuild steps', t => {
  const result = run(sandbox(t), ['--help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /set <name>/);
  assert.match(result.stdout, /render/);
  assert.doesNotMatch(result.stdout, /framework-13/);
});

test('sets, gets, lists, searches, and removes without a tty', t => {
  const dir = sandbox(t);
  const path = library(dir);
  const set = run(dir, ['--path', path, 'set', 'review-diff', '--description', 'Short label', '--body', 'Look at the diff.\n']);
  assert.equal(set.status, 0, set.stderr);
  assert.match(set.stdout, /Saved \/review-diff/);
  const got = run(dir, ['--path', path, 'get', 'review-diff', '--json']);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(JSON.parse(got.stdout), { name: 'review-diff', description: 'Short label', body: 'Look at the diff.\n' });
  const listed = run(dir, ['--path', path, 'list']);
  assert.equal(listed.stdout, 'review-diff\tShort label\n');
  const found = run(dir, ['--path', path, 'search', 'DIFF']);
  assert.equal(found.stdout, 'review-diff\tShort label\n');
  assert.doesNotMatch(found.stdout, /Look at the diff/);
  const blocked = run(dir, ['--path', path, 'remove', 'review-diff']);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /--yes/);
  assert.match(run(dir, ['--path', path, 'get', 'review-diff', '--json']).stdout, /Look at the diff/);
  const removed = run(dir, ['--path', path, 'remove', 'review-diff', '--yes']);
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(run(dir, ['--path', path, 'list', '--json']).stdout, '[]\n');
});

test('reads stdin and markdown files, and reserves public names', t => {
  const dir = sandbox(t);
  const path = library(dir);
  const piped = run(dir, ['--path', path, 'set', 'from-stdin'], { input: 'Piped body\n' });
  assert.equal(piped.status, 0, piped.stderr);
  const file = join(dir, 'note.md');
  writeFileSync(file, '---\ndescription: "From file"\n---\nFile body\n');
  const fromFile = run(dir, ['--path', path, 'set', 'from-file', '--file', file]);
  assert.equal(fromFile.status, 0, fromFile.stderr);
  const got = JSON.parse(run(dir, ['--path', path, 'get', 'from-file', '--json']).stdout);
  assert.equal(got.description, 'From file');
  assert.equal(got.body, 'File body\n');
  const reserved = run(dir, ['--path', path, '--public-name', 'from-file', 'set', 'from-file', '--body', 'Nope\n']);
  assert.equal(reserved.status, 1);
  assert.match(reserved.stderr, /reserved or already public/);
  const publicDir = join(dir, 'public', 'nested');
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(join(publicDir, 'public-demo.md'), 'demo');
  const collision = run(dir, ['--path', path, '--public-dir', join(dir, 'public'), 'set', 'public-demo', '--body', 'Nope\n']);
  assert.match(collision.stderr, /reserved or already public/);
  const model = run(dir, ['--path', path, 'set', 'model', '--body', 'Nope\n']);
  assert.equal(model.status, 1);
  assert.doesNotMatch(model.stderr, /Nope/);
});

test('does not echo invalid library text', t => {
  const dir = sandbox(t);
  const path = library(dir);
  writeFileSync(path, '{invalid private-marker}', { mode: 0o600 });
  const result = run(dir, ['--path', path, 'list']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Invalid library JSON/);
  assert.doesNotMatch(result.stderr, /private-marker/);
});

test('renders both adapters and keeps the previous generation on bad input', t => {
  const dir = sandbox(t);
  const path = library(dir);
  const runtime = join(dir, 'runtime');
  const pi = join(dir, 'dest', 'pi');
  const opencode = join(dir, 'dest', 'opencode');
  const configDir = join(dir, 'config', 'prompt-library');
  mkdirSync(configDir, { recursive: true });
  writeFileSync(join(configDir, 'config.json'), JSON.stringify({
    adapters: {
      pi: { destination: pi },
      opencode: { destination: opencode },
    },
  }));
  const saved = run(dir, ['--path', path, 'set', 'fixture-note', '--description', 'Synthetic', '--body', 'Synthetic test marker\n']);
  assert.equal(saved.status, 0, saved.stderr);
  const rendered = run(dir, ['--path', path, '--runtime', runtime, 'render']);
  assert.equal(rendered.status, 0, rendered.stderr);
  assert.match(readFileSync(join(runtime, 'current', 'pi', 'fixture-note.md'), 'utf8'), /Synthetic test marker/);
  assert.match(readFileSync(join(runtime, 'current', 'opencode', 'fixture-note.md'), 'utf8'), /Synthetic test marker/);
  assert.equal(readlinkSync(pi), resolve(runtime, 'current', 'pi'));
  assert.equal(readlinkSync(opencode), resolve(runtime, 'current', 'opencode'));
  const current = readlinkSync(join(runtime, 'current'));
  const invalid = join(dir, 'invalid.json');
  writeFileSync(invalid, '{invalid private-marker}', { mode: 0o600 });
  const failed = run(dir, ['--runtime', runtime, 'render', '--from', invalid]);
  assert.equal(failed.status, 1);
  assert.doesNotMatch(failed.stderr, /private-marker/);
  assert.equal(readlinkSync(join(runtime, 'current')), current);
  const unlinked = run(dir, ['--path', path, '--runtime', join(dir, 'other-runtime'), 'render', '--no-link']);
  assert.equal(unlinked.status, 0, unlinked.stderr);
  assert.equal(readlinkSync(pi), resolve(runtime, 'current', 'pi'));
});

test('edits through PROMPT_LIBRARY_EDITOR and leaves the library on cancel', t => {
  const dir = sandbox(t);
  const path = library(dir);
  const editor = `sh -c 'printf "%s\\n" "Synthetic body" > "$1"' test`;
  const edited = run(dir, ['--path', path, 'edit', 'fixture-note'], { env: { PROMPT_LIBRARY_EDITOR: editor } });
  assert.equal(edited.status, 0, edited.stderr);
  assert.match(edited.stdout, /Saved \/fixture-note/);
  assert.match(run(dir, ['--path', path, 'get', 'fixture-note']).stdout, /Synthetic body/);
  const before = readFileSync(path);
  const cancelled = run(dir, ['--path', path, 'edit', 'fixture-note'], { env: { PROMPT_LIBRARY_EDITOR: 'false' } });
  assert.equal(cancelled.status, 1);
  assert.match(cancelled.stderr, /not changed/);
  assert.deepEqual(readFileSync(path), before);
  const same = run(dir, ['--path', path, 'edit', 'fixture-note'], { env: { PROMPT_LIBRARY_EDITOR: 'true' } });
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /No changes saved/);
  assert.deepEqual(readFileSync(path), before);
});
