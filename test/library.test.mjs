import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeDocument, encodeDocument, parseLibrary } from '../src/core/library.mjs';
import { MAX_LIBRARY_BYTES } from '../src/core/names.mjs';

const marker = 'private-marker';

test('accepts a description and body', () => {
  const entries = parseLibrary(JSON.stringify({ 'review-diff': { description: 'Short', body: 'Look\n' } }));
  assert.equal(entries.size, 1);
  assert.deepEqual(entries.get('review-diff'), { description: 'Short', body: 'Look\n' });
});

test('rejects unsafe names, collisions, and bad records without echoing the body', () => {
  for (const name of ['../escape', 'Upper', 'model', 'a'.repeat(65), 'public-demo']) {
    assert.throws(() => parseLibrary(JSON.stringify({ [name]: { body: marker } }), { publicNames: ['public-demo'] }));
  }
  const samples = [
    'null',
    '[]',
    `{bad ${marker}`,
    JSON.stringify({ valid: { body: ' ' } }),
    JSON.stringify({ valid: { body: marker, extra: true } }),
    JSON.stringify({ valid: { body: marker, description: 'line\nbreak' } }),
    JSON.stringify({ valid: { body: `has\0null` } }),
  ];
  for (const input of samples) {
    assert.throws(() => parseLibrary(input), error => !error.message.includes(marker));
  }
});

test('rejects libraries over 1 MiB', () => {
  assert.throws(() => parseLibrary(`{"a":{"body":"${'x'.repeat(MAX_LIBRARY_BYTES)}"}}`), /1 MiB/);
});

test('round-trips optional description frontmatter', () => {
  const encoded = encodeDocument('review-diff', { description: 'Quote "here"', body: 'Body\n' });
  assert.deepEqual(decodeDocument(encoded), { description: 'Quote "here"', body: 'Body\n' });
  assert.deepEqual(decodeDocument('Plain body\n'), { body: 'Plain body\n' });
  assert.throws(() => decodeDocument('---\ndescription: "\\x"\n---\nbody\n'), /JSON-style/);
});
