import { lstatSync, readFileSync } from 'node:fs';
import { PromptError } from '../errors.mjs';
import { MAX_LIBRARY_BYTES } from '../core/names.mjs';

export function fileExists(path) {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile()) throw new PromptError('Refusing to use a path that is not a regular file.');
    return true;
  } catch (error) {
    if (error instanceof PromptError) throw error;
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export function readPrivateFile(path) {
  if (!fileExists(path)) return null;
  const stat = lstatSync(path);
  if (stat.size > MAX_LIBRARY_BYTES) throw new PromptError('The prompt library exceeds 1 MiB.');
  return readFileSync(path);
}

export function sameBytes(left, right) {
  if (left === null || right === null) return left === right;
  return left.equals(right);
}
