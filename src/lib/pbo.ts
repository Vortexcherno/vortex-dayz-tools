/**
 * PBO archive reader (Bohemia Interactive packed bank).
 *
 * Layout: a list of header entries, each
 *   asciiz filename | u32 packingMethod | u32 originalSize | u32 reserved | u32 timestamp | u32 dataSize
 * The first entry may be a "product" entry (empty name, method 'Vers') followed by
 * asciiz key/value pairs terminated by an empty string. A fully zeroed entry with an
 * empty name terminates the header. File data blocks follow in header order, then
 * optionally a 0x00 byte and a 20-byte SHA-1 checksum.
 *
 * Compressed entries (method 'Cprs', or method 0 with originalSize != dataSize) use
 * Bohemia's LZSS variant with a trailing 32-bit additive checksum.
 *
 * Encrypted / obfuscated archives are detected and reported, never circumvented.
 */

export const METHOD_UNCOMPRESSED = 0x00000000;
export const METHOD_COMPRESSED = 0x43707273; // 'Cprs'
export const METHOD_VERSION = 0x56657273; // 'Vers'
export const METHOD_ENCRYPTED = 0x456e6372; // 'Encr'

export interface PboEntry {
  name: string;
  method: number;
  originalSize: number;
  timestamp: number;
  dataSize: number;
  offset: number;
  compressed: boolean;
  encrypted: boolean;
}

export interface PboArchive {
  properties: Record<string, string>;
  entries: PboEntry[];
  warnings: string[];
  dataEnd: number;
}

export class PboError extends Error {
  constructor(
    message: string,
    public kind: 'damaged' | 'protected' | 'limit' = 'damaged',
  ) {
    super(message);
  }
}

export interface PboLimits {
  maxEntries: number;
  maxEntrySize: number;
  maxNameLength: number;
}

export const DEFAULT_PBO_LIMITS: PboLimits = {
  maxEntries: 200_000,
  maxEntrySize: 256 * 1024 * 1024,
  maxNameLength: 1024,
};

function readAsciiz(bytes: Uint8Array, pos: number, max: number): [string, number] {
  let end = pos;
  const limit = Math.min(bytes.length, pos + max + 1);
  while (end < limit && bytes[end] !== 0) end++;
  if (end >= limit) throw new PboError(end >= bytes.length ? 'Unexpected end of file while reading the PBO header' : 'A filename in the PBO header is unreasonably long');
  let s = '';
  for (let k = pos; k < end; k++) s += String.fromCharCode(bytes[k]);
  return [s, end + 1];
}

export function readPbo(bytes: Uint8Array, limits: PboLimits = DEFAULT_PBO_LIMITS): PboArchive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const properties: Record<string, string> = {};
  const entries: PboEntry[] = [];
  const warnings: string[] = [];
  let pos = 0;
  let first = true;
  for (;;) {
    if (entries.length > limits.maxEntries) throw new PboError(`The archive lists more than ${limits.maxEntries} files`, 'limit');
    const [name, p] = readAsciiz(bytes, pos, limits.maxNameLength);
    pos = p;
    if (pos + 20 > bytes.length) throw new PboError('Unexpected end of file inside a PBO header entry');
    const method = view.getUint32(pos, true);
    const originalSize = view.getUint32(pos + 4, true);
    const timestamp = view.getUint32(pos + 12, true);
    const dataSize = view.getUint32(pos + 16, true);
    pos += 20;
    if (name === '') {
      if (method === METHOD_VERSION && first) {
        // product entry: key/value pairs
        for (let guard = 0; guard < 10_000; guard++) {
          const [k, p2] = readAsciiz(bytes, pos, limits.maxNameLength * 64);
          pos = p2;
          if (k === '') break;
          const [v, p3] = readAsciiz(bytes, pos, limits.maxNameLength * 64);
          pos = p3;
          properties[k] = v;
        }
        first = false;
        continue;
      }
      break; // terminator
    }
    first = false;
    const encrypted = method === METHOD_ENCRYPTED;
    const compressed = method === METHOD_COMPRESSED || (method === METHOD_UNCOMPRESSED && originalSize !== 0 && originalSize !== dataSize);
    if (!encrypted && method !== METHOD_COMPRESSED && method !== METHOD_UNCOMPRESSED)
      warnings.push(`"${name}" uses an unknown packing method 0x${method.toString(16)}`);
    entries.push({ name: name.replace(/\\/g, '/'), method, originalSize, timestamp, dataSize, offset: 0, compressed, encrypted });
  }
  let offset = pos;
  for (const e of entries) {
    e.offset = offset;
    offset += e.dataSize;
  }
  if (offset > bytes.length) {
    throw new PboError(`The header describes ${offset} bytes of data but the file is only ${bytes.length} bytes. The archive is truncated, damaged or deliberately obfuscated.`);
  }
  if (entries.some((e) => e.encrypted)) warnings.push('This archive contains encrypted entries. They cannot be read and will not be decrypted.');
  const weird = entries.filter((e) => /[\x00-\x1f]/.test(e.name) || e.name.includes('..'));
  if (weird.length) warnings.push(`${weird.length} entr${weird.length === 1 ? 'y has' : 'ies have'} suspicious filenames (control characters or ".."); this often indicates an obfuscated archive.`);
  return { properties, entries, warnings, dataEnd: offset };
}

/** Bohemia LZSS decompression with bounds checks and checksum verification. */
export function lzssDecompress(input: Uint8Array, expectedSize: number, maxSize = DEFAULT_PBO_LIMITS.maxEntrySize): Uint8Array {
  if (expectedSize > maxSize) throw new PboError(`Entry would decompress to ${expectedSize} bytes (limit ${maxSize})`, 'limit');
  const out = new Uint8Array(expectedSize);
  let o = 0;
  let i = 0;
  let checksum = 0;
  while (o < expectedSize) {
    if (i >= input.length) throw new PboError('Compressed data ended early');
    const flags = input[i++];
    for (let bit = 0; bit < 8 && o < expectedSize; bit++) {
      if (flags & (1 << bit)) {
        if (i >= input.length) throw new PboError('Compressed data ended early');
        const b = input[i++];
        out[o++] = b;
        checksum = (checksum + b) >>> 0;
      } else {
        if (i + 1 >= input.length) throw new PboError('Compressed data ended early');
        const b1 = input[i++];
        const b2 = input[i++];
        const distance = b1 | ((b2 & 0xf0) << 4);
        let len = (b2 & 0x0f) + 3;
        let r = o - distance;
        if (len > expectedSize - o) len = expectedSize - o;
        for (let k = 0; k < len; k++, r++) {
          const b = r < 0 ? 0x20 : out[r];
          out[o++] = b;
          checksum = (checksum + b) >>> 0;
        }
      }
    }
  }
  if (i + 4 <= input.length) {
    const stored = (input[i] | (input[i + 1] << 8) | (input[i + 2] << 16) | (input[i + 3] << 24)) >>> 0;
    if (stored !== checksum) throw new PboError('Checksum mismatch after decompression (damaged or protected entry)');
  }
  return out;
}

export function extractEntry(bytes: Uint8Array, e: PboEntry, limits: PboLimits = DEFAULT_PBO_LIMITS): Uint8Array {
  if (e.encrypted) throw new PboError(`"${e.name}" is encrypted`, 'protected');
  if (e.dataSize > limits.maxEntrySize) throw new PboError(`"${e.name}" is larger than the ${limits.maxEntrySize}-byte limit`, 'limit');
  const raw = bytes.subarray(e.offset, e.offset + e.dataSize);
  if (!e.compressed) return raw;
  return lzssDecompress(raw, e.originalSize, limits.maxEntrySize);
}

/* ---------- Writers (used by tests and for building fixtures) ---------- */

/** Simple greedy LZSS compressor compatible with lzssDecompress. */
export function lzssCompress(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  let checksum = 0;
  for (const b of data) checksum = (checksum + b) >>> 0;
  while (i < data.length) {
    const flagPos = out.length;
    out.push(0);
    let flags = 0;
    for (let bit = 0; bit < 8 && i < data.length; bit++) {
      let bestLen = 0,
        bestDist = 0;
      const start = Math.max(0, i - 4095);
      for (let j = start; j < i; j++) {
        let l = 0;
        while (l < 18 && i + l < data.length && data[j + l] === data[i + l]) l++;
        if (l > bestLen) {
          bestLen = l;
          bestDist = i - j;
        }
      }
      if (bestLen >= 3) {
        out.push(bestDist & 0xff, ((bestDist >> 4) & 0xf0) | (bestLen - 3));
        i += bestLen;
      } else {
        flags |= 1 << bit;
        out.push(data[i++]);
      }
    }
    out[flagPos] = flags;
  }
  out.push(checksum & 0xff, (checksum >>> 8) & 0xff, (checksum >>> 16) & 0xff, (checksum >>> 24) & 0xff);
  return new Uint8Array(out);
}

export interface PboWriteFile {
  name: string;
  data: Uint8Array;
  compress?: boolean;
}

export function writePbo(files: PboWriteFile[], properties: Record<string, string> = {}): Uint8Array {
  const parts: number[] = [];
  const enc = new TextEncoder();
  const asciiz = (s: string) => {
    parts.push(...enc.encode(s), 0);
  };
  const u32 = (n: number) => parts.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff);
  const blocks: Uint8Array[] = [];
  if (Object.keys(properties).length) {
    asciiz('');
    u32(METHOD_VERSION);
    u32(0);
    u32(0);
    u32(0);
    u32(0);
    for (const [k, v] of Object.entries(properties)) {
      asciiz(k);
      asciiz(v);
    }
    asciiz('');
  }
  for (const f of files) {
    const block = f.compress ? lzssCompress(f.data) : f.data;
    asciiz(f.name.replace(/\//g, '\\'));
    u32(f.compress ? METHOD_COMPRESSED : 0);
    u32(f.compress ? f.data.length : 0);
    u32(0);
    u32(0);
    u32(block.length);
    blocks.push(block);
  }
  asciiz('');
  for (let k = 0; k < 5; k++) u32(0);
  const header = new Uint8Array(parts);
  const total = header.length + blocks.reduce((a, b) => a + b.length, 0) + 21;
  const out = new Uint8Array(total);
  out.set(header, 0);
  let p = header.length;
  for (const b of blocks) {
    out.set(b, p);
    p += b.length;
  }
  return out; // trailing 0x00 + zeroed SHA-1 placeholder
}
