import { spawn } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeDocument } from './core/library.mjs';
import { PromptError } from './errors.mjs';

function scratchParent(env) {
  const base = env.XDG_RUNTIME_DIR;
  if (!base) throw new PromptError('XDG_RUNTIME_DIR is required for private editor scratch files.');
  let stat;
  try {
    stat = lstatSync(base);
  } catch (error) {
    if (error.code === 'ENOENT') throw new PromptError('XDG_RUNTIME_DIR must be a private directory owned by you.');
    throw error;
  }
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) {
    throw new PromptError('XDG_RUNTIME_DIR must be a private directory owned by you.');
  }
  return base;
}

function waitForEditor(editor, file) {
  return new Promise((resolveEdit, rejectEdit) => {
    const child = spawn('sh', ['-c', `exec ${editor} "$1"`, 'prompt-library-editor', file], { stdio: 'inherit' });
    let interrupted = false;
    const onSignal = () => {
      interrupted = true;
      child.kill('SIGINT');
    };
    process.on('SIGINT', onSignal);
    child.once('error', rejectEdit);
    child.once('close', code => {
      process.off('SIGINT', onSignal);
      resolveEdit(code === 0 && !interrupted);
    });
  });
}

/** Returns the edited entry, or null when the file was left unchanged. */
export async function editEntry(name, current, env = process.env) {
  if (!process.stdin.isTTY && env.PROMPT_LIBRARY_EDITOR === undefined) {
    throw new PromptError('Set PROMPT_LIBRARY_EDITOR or use an interactive terminal to edit prompts.');
  }
  const scratch = mkdtempSync(join(scratchParent(env), 'prompt-library.'));
  try {
    const file = join(scratch, `${name}.md`);
    const initial = `---\ndescription: ${JSON.stringify(current?.description || '')}\n---\n${current?.body || ''}`;
    writeFileSync(file, initial, { mode: 0o600, flag: 'wx' });
    const editor = env.PROMPT_LIBRARY_EDITOR || env.VISUAL || env.EDITOR || 'vi';
    if (!await waitForEditor(editor, file)) throw new PromptError('Editor did not complete; the library was not changed.');
    const edited = readFileSync(file, 'utf8');
    if (edited === initial) return null;
    return decodeDocument(edited);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
