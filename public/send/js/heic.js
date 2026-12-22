// iPhone photos sent from the share sheet arrive as HEIC, which many PCs can't open. This gives them a JPG twin.
import { address } from './net.js';
let worker = null, last = 0; const jobs = new Map(), done = new Map();
export const isHeic = (i) => i.kind === 'file' && /hei[cf]$/i.test(i.type) || /\.hei[cf]$/i.test(i.name ?? '');
/** { jpg, small }, made once for each photo. */
export function toJpg(i) {
  if (!done.has(i.id)) done.set(i.id, (async () => {
    const r = await fetch(address(i)); if (!r.ok) throw new Error('gone'); const file = await r.blob();
    worker ??= (() => { const w = new Worker('/send/js/heic-worker.js'); w.onmessage = ({ data }) => { const j = jobs.get(data.n); jobs.delete(data.n); if (data.error) j.no(new Error(data.error)); else j.ok(data); }; w.onerror = () => { for (const j of jobs.values()) j.no(new Error('converter')); jobs.clear(); worker = null; }; return w; })();
    return new Promise((ok, no) => { const n = ++last; jobs.set(n, { ok, no }); worker.postMessage({ n, file }); });
  })().catch((e) => { done.delete(i.id); throw e; }));
  return done.get(i.id);
}
