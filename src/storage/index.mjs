import { PromptError } from '../errors.mjs';
import { createAgeStorage } from './age.mjs';
import { createFileStorage } from './file.mjs';

export function openStorage(storage) {
  if (storage.type === 'file') return createFileStorage(storage.path);
  if (storage.type === 'age') return createAgeStorage(storage);
  throw new PromptError('Storage type must be file or age.');
}
