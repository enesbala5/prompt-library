import { encodeDocument } from '../core/library.mjs';

export const piAdapter = {
  id: 'pi',
  filename: name => `${name}.md`,
  render: (name, entry) => encodeDocument(name, entry),
};
