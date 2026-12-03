import { PromptError } from './errors.mjs';

export function parseArgs(argv) {
  const flags = {
    help: false,
    json: false,
    yes: false,
    link: true,
    body: undefined,
    file: undefined,
    description: undefined,
    config: undefined,
    storage: undefined,
    path: undefined,
    from: undefined,
    dir: undefined,
    identity: undefined,
    runtime: undefined,
    publicDir: undefined,
    publicNames: [],
  };
  const positionals = [];
  const take = (name, index) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new PromptError(`Missing value for ${name}.`);
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--json': flags.json = true; break;
      case '--yes': flags.yes = true; break;
      case '--no-link': flags.link = false; break;
      case '--help':
      case '-h': flags.help = true; break;
      case '--body': flags.body = take(arg, index); index += 1; break;
      case '--file': flags.file = take(arg, index); index += 1; break;
      case '--description': flags.description = take(arg, index); index += 1; break;
      case '--config': flags.config = take(arg, index); index += 1; break;
      case '--storage': flags.storage = take(arg, index); index += 1; break;
      case '--path': flags.path = take(arg, index); index += 1; break;
      case '--from': flags.from = take(arg, index); index += 1; break;
      case '--dir': flags.dir = take(arg, index); index += 1; break;
      case '--identity': flags.identity = take(arg, index); index += 1; break;
      case '--runtime': flags.runtime = take(arg, index); index += 1; break;
      case '--public-dir': flags.publicDir = take(arg, index); index += 1; break;
      case '--public-name': flags.publicNames.push(take(arg, index)); index += 1; break;
      default:
        if (arg.startsWith('--')) throw new PromptError(`Unknown option ${arg}.`);
        positionals.push(arg);
    }
  }
  return { command: positionals[0], args: positionals.slice(1), flags };
}
