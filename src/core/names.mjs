import { PromptError } from '../errors.mjs';

/** Pi built-in command names. A library entry must not shadow them. */
export const RESERVED = new Set(`settings model models tree thinking scoped-models export import share bug copy name session sessions changelog hotkeys fork trust login logout new compact resume reload quit exit help connect status undo redo init review goal diff agent agents mcp themes theme timeline rename editor commands sidebar-tui rewind constructor`.split(' '));

export const NAME_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const MAX_NAME_LENGTH = 64;
export const MAX_DESCRIPTION_LENGTH = 160;
export const MAX_LIBRARY_BYTES = 1024 * 1024;

export function validateName(name, context = {}) {
  const reserved = context.reserved ?? RESERVED;
  const publicNames = context.publicNames ?? [];
  if (typeof name !== 'string' || name.length > MAX_NAME_LENGTH || !NAME_PATTERN.test(name)) {
    throw new PromptError('Use a lowercase command name like review-diff (up to 64 characters).');
  }
  if (reserved.has(name) || publicNames.includes(name)) {
    throw new PromptError(`/${name} is reserved or already public.`);
  }
}
