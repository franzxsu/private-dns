// Asks a real DNS service. If the first one is slow or down, the second is asked too and the quicker answer wins.
import { buildQuery, inspect } from './dns.js';

export const SERVICES = {
  google: 'https://dns.google/dns-query',
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  quad9: 'https://dns.quad9.net/dns-query',
};
const BACKUP = { google: 'cloudflare', cloudflare: 'google', quad9: 'cloudflare' };
const PATIENCE = 900, LIMIT = 4000;

async function ask(url, q, subnet) {
  const r = await fetch(url, {
    method: 'POST', body: buildQuery(q, subnet), signal: AbortSignal.timeout(LIMIT),
    headers: { 'content-type': 'application/dns-message', accept: 'application/dns-message' },
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = new Uint8Array(await r.arrayBuffer()), info = inspect(body);
  if (!info || info.qlen !== q.question.length) throw new Error('unreadable answer');
  if (info.rcode === 2) throw Object.assign(new Error('server failure'), { answer: { body, info } });
  return { body, info };
}

/** @returns {Promise<{ body: Uint8Array, info: object, by: string }>} */
export async function resolve(q, first, subnet, urls = SERVICES) {
  const second = BACKUP[first];
  // only Google uses the rough location, so nobody else is sent it
  const go = (s) => ask(urls[s], q, s === 'google' ? subnet : null).then((a) => ({ ...a, by: s }));
  const main = go(first);
  let timer;
  const backup = new Promise((ok, no) => {
    let begun = false;
    const start = () => { if (!begun) { begun = true; go(second).then(ok, no); } };
    timer = setTimeout(start, PATIENCE);
    main.catch(start);
  });
  try { return await Promise.any([main, backup]); } catch (e) {
    const failed = e.errors?.find((x) => x.answer); // both services say the name is broken: that is the answer
    if (failed) return { ...failed.answer, by: second };
    throw e;
  } finally { clearTimeout(timer); }
}

// Answers are kept for as long as their owner allows. This lives in memory, so it is quick but forgetful.
const kept = new Map(), ROOM = 4000;
export function recall(k, now) {
  const e = kept.get(k);
  if (!e) return null;
  kept.delete(k);
  if (e.until <= now) return null;
  kept.set(k, e); // most recently used goes last
  return e;
}
export function remember(k, e) {
  kept.set(k, e);
  if (kept.size > ROOM) kept.delete(kept.keys().next().value);
}
