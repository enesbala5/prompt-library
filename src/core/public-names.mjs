import { readdirSync } from 'node:fs';
import { basename } from 'node:path';
import { PromptError } from '../errors.mjs';

export function publicNamesIn(dir) {
  if (!dir) return [];
  let entries;
  try {
    entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    if (error.code === 'ENOTDIR') throw new PromptError('Public template path must be a directory.');
    throw error;
  }
  return entries.filter(entry => entry.isFile() && entry.name.endsWith('.md')).map(entry => basename(entry.name, '.md'));
}
