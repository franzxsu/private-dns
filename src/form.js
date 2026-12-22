// Takes a form apart while it is still arriving. The built-in way keeps the whole form in memory, and a video from the share sheet doesn't fit there.
const bytes = (s) => new TextEncoder().encode(s);

/** The line that separates the fields, from the request's content type. */
export const boundaryOf = (type) => { const m = /;\s*boundary=(?:"([^"]{1,200})"|([^;\s"]{1,200}))/i.exec(type ?? ''); return m ? m[1] ?? m[2] : null; };

/** The file name in a field's headers, or null when it's plain text. */
export function fileNameOf(head) {
  const star = /[;\s]filename\*=utf-8''([^;\r\n]+)/i.exec(head); if (star) try { return decodeURIComponent(star[1].trim()); } catch { /* the other one, then */ }
  const m = /[;\s]filename=(?:"((?:\\.|[^"\\])*)"|([^;\r\n]*))/i.exec(head); return m ? (m[1]?.replace(/\\(["\\])/g, '$1') ?? m[2].trim()).replace(/%22/g, '"').replace(/%0D%0A|%0A|%0D/gi, ' ') : null;
}
export const typeOf = (head) => /^content-type:\s*([^;\r\n]+)/im.exec(head)?.[1].trim().toLowerCase() ?? '';

/**
 * Reads the form piece by piece. `open(head)` is called for every field and gives back something with push(bytes) and end().
 * Answers false if the form stopped before its end.
 */
export async function readForm(body, boundary, open) {
  if (!body || !boundary) return false;
  const line = bytes(`\r\n--${boundary}`), gap = bytes('\r\n\r\n');
  let b = bytes('\r\n'), head = false, field = null; // b is what has arrived and isn't handed on yet
  const find = (what) => { for (let i = b.indexOf(what[0]); i >= 0 && i + what.length <= b.length; i = b.indexOf(what[0], i + 1)) { let k = 1; while (k < what.length && b[i + k] === what[k]) k++; if (k === what.length) return i; } return -1; };
  for await (const c of body) {
    if (b.length) { const n = new Uint8Array(b.length + c.length); n.set(b); n.set(c, b.length); b = n; } else b = c;
    for (;;) {
      if (head) { // right after a separator: two dashes mean the end, anything else is the next field's headers
        if (b.length < 2) break;
        if (b[0] === 45 && b[1] === 45) return true;
        const i = find(gap); if (i < 0) { if (b.length > 16384) return false; break; }
        field = open(new TextDecoder().decode(b.subarray(0, i))); b = b.subarray(i + gap.length); head = false;
      }
      const i = find(line);
      if (i >= 0) { if (field) { if (i) field.push(b.subarray(0, i)); field.end(); field = null; } b = b.subarray(i + line.length); head = true; continue; }
      const sure = b.length - line.length + 1; // the rest could be the start of a separator
      if (sure > 0) { field?.push(b.subarray(0, sure)); b = b.subarray(sure); }
      break;
    }
  }
  return false;
}

/** A shared web page sometimes arrives as a copy of the page or as a bookmark file. This finds the address in it. */
export function pageOf(data) {
  const s = new TextDecoder('latin1').decode(data.subarray(0, 3e6)), tag = (r) => r.exec(s)?.[0], val = (t, k) => { const m = new RegExp(`\\b${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(t ?? ''); return m && (m[1] ?? m[2]); };
  const u = val(tag(/<link\b[^>]*\brel\s*=\s*["']?canonical\b[^>]*>/i), 'href') ?? val(tag(/<meta\b[^>]*\bproperty\s*=\s*["']?og:url\b[^>]*>/i), 'content')
    ?? (data.length > 4096 ? null : /^\s*(https?:\/\/\S+)\s*$/i.exec(s)?.[1] ?? /<key>URL<\/key>\s*<string>([^<]+)</.exec(s)?.[1] ?? /^URL=(\S+)/m.exec(s)?.[1] ?? (s.startsWith('bplist') ? /https?:\/\/[\x21-\x7e]+/.exec(s)?.[0] : null));
  return /^https?:\/\//i.test(u ?? '') ? u.replace(/&amp;/g, '&') : null;
}
