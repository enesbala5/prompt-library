#!/usr/bin/env node
import { main } from '../src/cli.mjs';

main(process.argv.slice(2)).catch(error => {
  const message = error?.code ? `Operation failed (${error.code}).` : error.message;
  console.error(`prompt-library: ${message}`);
  process.exitCode = 1;
});
