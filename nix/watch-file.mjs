import { spawn } from 'node:child_process';
import { watchFile } from 'node:fs';

const [file, render] = process.argv.slice(2);
let pending = false;
let running = false;

function requestRender() {
  pending = true;
  if (running) return;
  pending = false;
  running = true;
  const child = spawn(render, { stdio: ['ignore', 'inherit', 'inherit'] });
  child.on('error', error => console.error(`Could not start the prompt renderer (${error.code}).`));
  child.on('close', () => {
    running = false;
    if (pending) requestRender();
  });
}

// Keep watching while a render runs: systemd path units can miss a second
// atomic replacement while their triggered service is still active.
// Stat the file itself so creation works even if its parent doesn't exist yet.
watchFile(file, { interval: 1000 }, requestRender);
requestRender();
