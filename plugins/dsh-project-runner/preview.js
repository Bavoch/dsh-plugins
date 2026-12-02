import { createConnection } from 'node:net';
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

function canConnect(address, signal) {
  const url = new URL(address);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  return new Promise(resolve => {
    const socket = createConnection({ host, port, signal, autoSelectFamily: true });
    const finish = ready => {
      socket.destroy();
      resolve(ready);
    };
    socket.setTimeout(500, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

export async function waitForPreview(handle, signal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(60_000)]);
  const { stdout, stderr } = handle.collected;
  while (!deadline.aborted) {
    const candidates = new Set([
      ...previewCandidates(stdout?.readFrom(0).text ?? ''), ...previewCandidates(stderr?.readFrom(0).text ?? ''),
    ]);
    for (const address of candidates) {
      if (deadline.aborted) return;
      if (await canConnect(address, deadline) && !deadline.aborted) return address;
    }
    await delay(450, undefined, { signal: deadline }).catch(() => {});
  }
}
