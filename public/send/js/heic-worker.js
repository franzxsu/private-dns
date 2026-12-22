// Turns an iPhone's HEIC photo into a JPG, beside the page so nothing freezes. The converter is libheif (LGPL-3.0).
/* global libheif */
importScripts('/send/lib/libheif.js');
const lib = new Promise((ok, no) => { const m = libheif({ locateFile: (f) => `/send/lib/${f}`, onRuntimeInitialized: () => setTimeout(() => ok(m)), onAbort: no }); });
onmessage = async ({ data: { n, file } }) => {
  try {
    const h = await lib, [img] = new h.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer())); if (!img) throw new Error('not a photo');
    const w = img.get_width(), t = img.get_height(), px = new ImageData(w, t); await new Promise((ok, no) => img.display(px, (d) => (d ? ok() : no(new Error('unreadable'))))); img.free?.();
    const c = new OffscreenCanvas(w, t); c.getContext('2d').putImageData(px, 0, 0); const jpg = await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
    const k = Math.min(1, 480 / Math.max(w, t)), s = new OffscreenCanvas(Math.round(w * k), Math.round(t * k)); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
    postMessage({ n, jpg, small: await s.convertToBlob({ type: 'image/jpeg', quality: 0.8 }) });
  } catch (e) { postMessage({ n, error: String(e) }); }
};
