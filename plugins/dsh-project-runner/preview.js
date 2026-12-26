import { createConnection } from 'node:net';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';

const localHosts = new Map([
  ['localhost', 'localhost'], ['127.0.0.1', '127.0.0.1'], ['0.0.0.0', '127.0.0.1'],
  ['[::1]', '[::1]'], ['[::]', '[::1]'],
]);
const advertisedAddress = /(?:\b(?:local|loopback)\s*:\s*|\b(?:listening|running|ready|available|started)\s+(?:on|at)\s*:?\s+|^)(https?:\/\/[^\s<>"'`]+)(?=\s|$)/i;

export function previewCandidates(text) {
  const urls = new Set();
  const clean = text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  for (const line of clean.split(/[\r\n]+/)) {
    const message = line.trim().replace(/^\[dev\]\s+/i, '');
    const address = message.match(advertisedAddress)?.[1];
    if (!address) continue;
    try {
      const url = new URL(address.replace(/[.,;]+$/, ''));
      const host = localHosts.get(url.hostname);
      if (!host || url.username || url.password) continue;
      url.hostname = host;
      urls.add(url.href);
    } catch {
      // Partial or decorated output can contain an incomplete URL.
    }
  }
  return [...urls].reverse();
}

// Only a refused local socket proves the server is gone. Slow responses,
// HTTP errors and ambiguous network failures must never trigger a restart.
export function previewRefused(address) {
  const url = new URL(address);
  if (!localHosts.has(url.hostname)) return false;
  return new Promise(resolve => {
    const socket = createConnection({
      host: url.hostname.replace(/^\[|\]$/g, ''),
      port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
    });
    const finish = refused => { socket.destroy(); resolve(refused); };
    socket.once('connect', () => finish(false));
    socket.once('error', error => finish(error.code === 'ECONNREFUSED'
      && (!error.errors || error.errors.every(item => item.code === 'ECONNREFUSED'))));
    socket.setTimeout(2500, () => finish(false));
  });
}

function canConnect(address, signal) {
  const url = new URL(address);
  return new Promise(resolve => {
    const get = url.protocol === 'https:' ? httpsGet : httpGet;
    const request = get(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]), agent: false }, response => {
      response.destroy();
      resolve(response.statusCode >= 200 && response.statusCode < 400);
    });
    request.once('error', () => resolve(false));
  });
}

// A listening dev server can precede the desktop window by many seconds.
export async function waitForWindow(handle, signal, runId, onStage) {
  const marker = '[dsh-window-ready] ' + runId + ' ';
  const delayedAt = Date.now() + 180_000;
  const lifetime = new AbortController();
  const until = AbortSignal.any([signal, lifetime.signal]);
  const end = () => lifetime.abort();
  handle.done.then(end, end);
  while (!until.aborted) {
    const output = handle.collected.stdout?.readFrom(0).text ?? '';
    const logs = (handle.collected.stderr?.readFrom(0).text ?? '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
    if (Date.now() >= delayedAt) onStage('windowDelayed');
    else if (/\bFinished .*target|\bRunning .*target[\\/]/.test(logs)) onStage('waitingForWindow');
    else if (/\b(?:Compiling|Building|Running DevCommand)\b/.test(logs)) onStage('compiling');
    else if (/Running BeforeDevCommand/.test(logs)) onStage('startingFrontend');
    const index = output.lastIndexOf(marker);
    if (index >= 0) {
      const line = output.slice(index + marker.length).split('\n');
      if (line.length > 1 && line[0].trim() === '-') return {};
      const url = line.length > 1 && previewCandidates(line[0])[0];
      if (url) return { url };
    }
    await delay(250, undefined, { signal: until }).catch(() => {});
  }
}

export async function waitForPreview(handle, signal, onDelayed) {
  const lifetime = new AbortController();
  const end = () => lifetime.abort();
  handle.done.then(end, end);
  const deadline = AbortSignal.any([signal, lifetime.signal]);
  const delayedAt = Date.now() + 60_000;
  const { stdout, stderr } = handle.collected;
  const candidates = new Set();
  while (!deadline.aborted) {
    if (Date.now() >= delayedAt) onDelayed?.();
    for (const stream of [stdout, stderr]) {
      for (const address of previewCandidates(stream?.readFrom(0).text ?? '')) {
        candidates.add(address);
        if (candidates.size > 8) candidates.delete(candidates.values().next().value);
      }
    }
    for (const address of candidates) {
      if (deadline.aborted) return;
      if (await canConnect(address, deadline) && !deadline.aborted) return address;
    }
    await delay(Date.now() >= delayedAt ? 2000 : 450, undefined, { signal: deadline }).catch(() => {});
  }
}
