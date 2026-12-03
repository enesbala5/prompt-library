import { PromptError } from '../errors.mjs';
import { MAX_DESCRIPTION_LENGTH, MAX_LIBRARY_BYTES, validateName } from './names.mjs';

const descriptionLine = /^description: (".*")$/;

export function parseLibrary(input, context = {}) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(String(input));
  if (bytes.length > MAX_LIBRARY_BYTES) throw new PromptError('The prompt library exceeds 1 MiB.');
  let json;
  try {
    json = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new PromptError('Invalid library JSON.');
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new PromptError('The library must be a JSON object.');
  }
  const entries = new Map();
  for (const [name, entry] of Object.entries(json)) {
    validateName(name, context);
    entries.set(name, normalizeEntry(name, entry));
  }
  return entries;
}

export function normalizeEntry(name, entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).some(key => !['description', 'body'].includes(key))) {
    throw new PromptError(`Invalid record for /${name}.`);
  }
  if (typeof entry.body !== 'string' || !entry.body.trim() || entry.body.includes('\0')) {
    throw new PromptError(`/${name} needs a nonempty Markdown body.`);
  }
  if (entry.description !== undefined && (typeof entry.description !== 'string' || entry.description.length > MAX_DESCRIPTION_LENGTH || /[\r\n\x00-\x1f]/.test(entry.description))) {
    throw new PromptError(`/${name} needs a one-line description of at most 160 characters.`);
  }
  const stored = { body: entry.body };
  if (entry.description) stored.description = entry.description;
  return stored;
}

export function serializeLibrary(entries) {
  const object = {};
  for (const name of [...entries.keys()].sort()) {
    const entry = entries.get(name);
    const stored = {};
    if (entry.description) stored.description = entry.description;
    stored.body = entry.body;
    object[name] = stored;
  }
  return `${JSON.stringify(object, null, 2)}\n`;
}

/** Markdown file shape shared by the Pi and OpenCode adapters. */
export function encodeDocument(name, entry) {
  const description = entry.description || name;
  return `---\ndescription: ${JSON.stringify(description)}\n---\n${entry.body}`;
}

/**
 * `--file` and stdin use this. A leading description frontmatter is optional.
 * `--body` is stored literally and is not parsed as a document.
 */
export function decodeDocument(text) {
  const normalized = String(text).replaceAll('\r\n', '\n');
  if (!normalized.startsWith('---\n')) return { body: normalized };
  const match = normalized.match(/^---\n([^\n]*)\n---\n/);
  if (!match) return { body: normalized };
  const description = match[1].match(descriptionLine);
  if (!description) return { body: normalized };
  let value;
  try {
    value = JSON.parse(description[1]);
  } catch {
    throw new PromptError('Use a double-quoted, JSON-style description.');
  }
  if (typeof value !== 'string') throw new PromptError('Use a double-quoted, JSON-style description.');
  const body = normalized.slice(match[0].length);
  return value ? { description: value, body } : { body };
}
