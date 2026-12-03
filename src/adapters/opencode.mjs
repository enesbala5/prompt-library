import { encodeDocument } from '../core/library.mjs';

// OpenCode parses command placeholders and shell interpolation itself.
// This adapter only writes the Markdown file.
export const opencodeAdapter = {
  id: 'opencode',
  filename: name => `${name}.md`,
  render: (name, entry) => encodeDocument(name, entry),
};
