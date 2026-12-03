import { PromptError } from '../errors.mjs';
import { opencodeAdapter } from './opencode.mjs';
import { piAdapter } from './pi.mjs';

/** Built-in adapters. Add a new file and register it here; core publish stays unchanged. */
export const adapters = {
  pi: piAdapter,
  opencode: opencodeAdapter,
};

export function selectAdapters(spec) {
  const ids = spec ? Object.keys(spec) : ['pi', 'opencode'];
  return ids.map(id => {
    const adapter = adapters[id];
    if (!adapter) throw new PromptError(`Unknown adapter ${id}.`);
    return { ...adapter, destination: spec?.[id]?.destination };
  });
}
