// Looks a name up in the blocklists.
//
// The lists hold over half a million names. Reading them as text on every start would burn through
// the 10 ms of CPU the free plan gives each request, so tools/build-lists.mjs packs them into a
// table of fingerprints that needs no parsing at all:
//
//   "PDNS" | count | built (unix seconds) | 65,537 bucket offsets | 16 bits | 16 bits | list bits
//
// The bucket a name falls in is another 16 bits, so every name has a 48-bit fingerprint.
// A name matches when it, or any parent of it, is in the table.

export const BIT = { light: 1, pro: 2, plus: 4, scam: 8 };

const mix = (h) => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };

/** Calls fn(fingerprint A, fingerprint B, index where the suffix starts) for "com", "example.com", "ads.example.com"… */
export function eachSuffix(name, fn) {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = name.length - 1; i >= -1; i--) {
    const c = i >= 0 ? name.charCodeAt(i) : 46;
    if (c === 46 && fn(mix(a), mix(b) & 0xffff, i + 1)) return;
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 15;
  }
}

export function openLists(buffer) {
  const head = new Uint32Array(buffer, 0, 3);
  if (head[0] !== 0x534e4450) throw new Error('lists.bin is not a packed list file');
  const n = head[1];
  const start = new Uint32Array(buffer, 12, 65537);
  let o = 12 + 65537 * 4;
  const mid = new Uint16Array(buffer, o, n); o += n * 2;
  const lo = new Uint16Array(buffer, o, n); o += n * 2;
  const bits = new Uint8Array(buffer, o, n);

  return {
    count: n, built: head[2],
    /** The broadest listed parent of `name` that is on one of the wanted lists, or null. */
    find(name, want) {
      let hit = null;
      eachSuffix(name, (a, b, at) => {
        for (let i = start[a >>> 16], end = start[(a >>> 16) + 1]; i < end; i++) {
          if (mid[i] === (a & 0xffff) && lo[i] === b && bits[i] & want) { hit = { bits: bits[i] & want, rule: name.slice(at) }; return true; }
        }
        return false;
      });
      return hit;
    },
  };
}
