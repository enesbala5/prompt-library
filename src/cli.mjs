import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from './args.mjs';
import { resolveConfig } from './config.mjs';
import { decodeDocument, encodeDocument, normalizeEntry, parseLibrary } from './core/library.mjs';
import { validateName } from './core/names.mjs';
import { linkDestinations, publish } from './core/publish.mjs';
import { editEntry } from './edit.mjs';
import { PromptError } from './errors.mjs';
import { openStorage } from './storage/index.mjs';
import { readPrivateFile } from './storage/files.mjs';

const help = `Usage: prompt-library <command> [options]

Commands:
  set <name>       Upsert from --body, --file, or stdin
  get <name>       Print one prompt
  list             Print names
  search <query>   Substring search of names, descriptions, and bodies
  remove <name>    Delete a prompt
  edit <name>      Open a prompt in an editor
  render           Publish Pi and OpenCode files

Options:
  --config <file>       JSON config (default: $XDG_CONFIG_HOME/prompt-library/config.json)
  --storage file|age    Storage backend
  --path <file>         Plaintext library for file storage
  --dir <dir>           Directory of prompts.json.age and agenix-rules.nix
  --identity <key>      SSH private key for age
  --runtime <dir>       Publish directory
  --public-dir <dir>    Directory of public .md names to avoid
  --public-name <name>  Extra reserved name (repeatable)
  --description <text>  Description used by set
  --body <text>         Prompt body used by set
  --file <path>         Markdown file used by set
  --from <file>         Decrypted JSON for render
  --json                JSON output for get, list, and search
  --yes                 Remove without asking
  --no-link             Publish without updating destination symlinks
  -h, --help            Show this help

Search is a case-insensitive substring match.
OpenCode runs shell interpolation in installed prompts. Only render prompts you trust.
Editor: $PROMPT_LIBRARY_EDITOR, $VISUAL, $EDITOR, then vi.`;

function one(command, args, noun) {
  if (args.length !== 1 || !args[0]) throw new PromptError(`Usage: prompt-library ${command} <${noun}>. See prompt-library --help.`);
  return args[0];
}

function none(command, args) {
  if (args.length !== 0) throw new PromptError(`Usage: prompt-library ${command}. See prompt-library --help.`);
}

function applyDescription(entry, flags) {
  if (flags.description === undefined) return entry;
  if (flags.description === '') {
    delete entry.description;
    return entry;
  }
  return { ...entry, description: flags.description };
}

function entryFromFlags(flags) {
  if (flags.body !== undefined && flags.file !== undefined) throw new PromptError('Pass either --body or --file.');
  if (flags.body !== undefined) return applyDescription({ body: flags.body }, flags);
  if (flags.file !== undefined) {
    let text;
    try {
      text = readFileSync(flags.file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') throw new PromptError('Prompt file was not found.');
      throw error;
    }
    return applyDescription(decodeDocument(text), flags);
  }
  if (process.stdin.isTTY) throw new PromptError('Pass --body, --file, or pipe the prompt on stdin.');
  return applyDescription(decodeDocument(readFileSync(0, 'utf8')), flags);
}

function sorted(entries) {
  return [...entries.entries()].sort((left, right) => left[0].localeCompare(right[0]));
}

function matches(name, entry, query) {
  const needle = query.toLowerCase();
  return name.toLowerCase().includes(needle)
    || (entry.description ?? '').toLowerCase().includes(needle)
    || entry.body.toLowerCase().includes(needle);
}

function writeList(entries, json) {
  const rows = sorted(entries);
  if (json) {
    const records = rows.map(([name, entry]) => ({ name, ...(entry.description ? { description: entry.description } : {}) }));
    process.stdout.write(`${JSON.stringify(records)}\n`);
    return;
  }
  for (const [name, entry] of rows) {
    process.stdout.write(entry.description ? `${name}\t${entry.description}\n` : `${name}\n`);
  }
}

async function confirmed(name, flags) {
  if (flags.yes) return true;
  if (!process.stdin.isTTY) throw new PromptError('Pass --yes to remove without a prompt.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`Remove /${name}? [y/N] `);
    return answer.trim().toLowerCase() === 'y';
  } finally {
    rl.close();
  }
}

function rejectMisplaced(command, flags) {
  const check = (present, commands) => {
    if (present && !commands.includes(command)) throw new PromptError(`That option is only valid with ${commands.join(' or ')}.`);
  };
  check(flags.body !== undefined || flags.file !== undefined || flags.description !== undefined, ['set']);
  check(flags.from, ['render']);
  check(flags.yes, ['remove']);
  check(flags.json, ['get', 'list', 'search']);
  check(flags.link === false, ['render']);
}

export async function main(argv) {
  const { command, args, flags } = parseArgs(argv);
  if (flags.help || !command || command === 'help') {
    process.stdout.write(`${help}\n`);
    return;
  }
  rejectMisplaced(command, flags);
  const config = resolveConfig(flags);
  const context = { publicNames: config.publicNames };
  const storage = openStorage(config.storage);

  if (command === 'set') {
    const name = one(command, args, 'name');
    validateName(name, context);
    const entry = normalizeEntry(name, entryFromFlags(flags));
    await storage.transaction(context, entries => { entries.set(name, entry); });
    process.stdout.write(`Saved /${name}.\n`);
    return;
  }
  if (command === 'get') {
    const name = one(command, args, 'name');
    validateName(name, context);
    const entry = storage.load(context).get(name);
    if (!entry) throw new PromptError(`No such prompt: /${name}.`);
    if (flags.json) {
      process.stdout.write(`${JSON.stringify({ name, ...(entry.description ? { description: entry.description } : {}), body: entry.body })}\n`);
    } else {
      process.stdout.write(encodeDocument(name, entry));
      if (!entry.body.endsWith('\n')) process.stdout.write('\n');
    }
    return;
  }
  if (command === 'list') {
    none(command, args);
    writeList(storage.load(context), flags.json);
    return;
  }
  if (command === 'search') {
    const query = one(command, args, 'query');
    const found = new Map(sorted(storage.load(context)).filter(([name, entry]) => matches(name, entry, query)));
    writeList(found, flags.json);
    return;
  }
  if (command === 'remove') {
    const name = one(command, args, 'name');
    validateName(name, context);
    if (!await confirmed(name, flags)) return;
    await storage.transaction(context, entries => {
      if (!entries.has(name)) throw new PromptError(`No such prompt: /${name}.`);
      entries.delete(name);
    });
    process.stdout.write(`Removed /${name}.\n`);
    return;
  }
  if (command === 'edit') {
    const name = one(command, args, 'name');
    validateName(name, context);
    let saved = false;
    await storage.transaction(context, async entries => {
      const next = await editEntry(name, entries.get(name));
      if (next === null) return false;
      entries.set(name, normalizeEntry(name, next));
      saved = true;
    });
    process.stdout.write(saved ? `Saved /${name}.\n` : 'No changes saved.\n');
    return;
  }
  if (command === 'render') {
    none(command, args);
    let entries;
    if (flags.from) {
      const raw = readPrivateFile(flags.from);
      if (!raw) throw new PromptError('Library file was not found.');
      entries = parseLibrary(raw, context);
    } else {
      if (!storage.exists()) throw new PromptError('Library file was not found.');
      entries = storage.load(context);
    }
    await publish(entries, config.runtime, config.adapters);
    if (config.link) linkDestinations(config.runtime, config.adapters);
    return;
  }
  throw new PromptError('Unknown command. See prompt-library --help.');
}
