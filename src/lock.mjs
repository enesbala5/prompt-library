import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync, constants } from 'node:fs';
import { dirname } from 'node:path';
import { PromptError } from './errors.mjs';

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

function stealIfStale(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
  const pid = Number(text.split(':', 1)[0]);
  if (!Number.isInteger(pid) || pid <= 0 || !alive(pid)) {
    try {
      unlinkSync(path);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return true;
  }
  return false;
}

function acquire(path) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(path, constants.O_CREAT | constants.O_EXCL | constants.O_RDWR, 0o600);
      const payload = `${process.pid}:${randomBytes(8).toString('hex')}`;
      writeSync(fd, payload);
      return { fd, payload };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!stealIfStale(path)) break;
    }
  }
  throw new PromptError('The library is locked by another prompt-library process.');
}

export async function withLock(path, fn) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const { fd, payload } = acquire(path);
  try {
    return await fn();
  } finally {
    closeSync(fd);
    try {
      if (readFileSync(path, 'utf8') === payload) unlinkSync(path);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}
