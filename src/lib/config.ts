/**
 * Shared model for parsed Enfusion/Real Virtuality configs, plus decoders for the
 * binarized format (config.bin, "raP") and the text format (config.cpp).
 */

export type CfgValue = string | number | CfgValue[];

export interface CfgClass {
  name: string;
  parent?: string;
  /** "class X;" forward declaration / external reference */
  extern?: boolean;
  /** "delete X;" */
  deleted?: boolean;
  props: Record<string, CfgValue>;
  classes: CfgClass[];
}

export class ConfigError extends Error {}

export function newClass(name: string, parent?: string): CfgClass {
  return { name, parent, props: {}, classes: [] };
}

export function findClass(c: CfgClass, name: string): CfgClass | undefined {
  const lower = name.toLowerCase();
  return c.classes.find((k) => k.name.toLowerCase() === lower);
}

export function getProp(c: CfgClass, name: string): CfgValue | undefined {
  const lower = name.toLowerCase();
  for (const k in c.props) if (k.toLowerCase() === lower) return c.props[k];
  return undefined;
}

/* ===================== Binarized config (raP) ===================== */

interface RapLimits {
  maxDepth: number;
  maxEntries: number;
}

export function isRap(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0x72 && bytes[2] === 0x61 && bytes[3] === 0x50;
}

export function decodeRap(bytes: Uint8Array, limits: RapLimits = { maxDepth: 64, maxEntries: 2_000_000 }): CfgClass {
  if (!isRap(bytes)) throw new ConfigError('Not a binarized config (missing "\\0raP" signature)');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let total = 0;
  const visited = new Set<number>();
  const len = bytes.length;
  const need = (pos: number, n: number) => {
    if (pos + n > len) throw new ConfigError('Binarized config ends unexpectedly (damaged file)');
  };
  const asciiz = (pos: number): [string, number] => {
    let end = pos;
    while (end < len && bytes[end] !== 0) end++;
    if (end >= len) throw new ConfigError('Unterminated string in binarized config');
    let s = '';
    for (let k = pos; k < end; k++) s += String.fromCharCode(bytes[k]);
    // Decode UTF-8 if needed
    if (/[\x80-\xff]/.test(s)) {
      try {
        s = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(pos, end));
      } catch {
        /* keep latin1 */
      }
    }
    return [s, end + 1];
  };
  const compressedInt = (pos: number): [number, number] => {
    let result = 0,
      shift = 0;
    for (let k = 0; k < 5; k++) {
      need(pos, 1);
      const b = bytes[pos++];
      result += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return [result, pos];
      shift += 7;
    }
    throw new ConfigError('Invalid compressed integer in binarized config');
  };
  const scalar = (type: number, pos: number): [CfgValue, number] => {
    switch (type) {
      case 0:
      case 4:
        return asciiz(pos);
      case 1:
        need(pos, 4);
        return [Math.round(view.getFloat32(pos, true) * 1e6) / 1e6, pos + 4];
      case 2:
        need(pos, 4);
        return [view.getInt32(pos, true), pos + 4];
      case 6:
        need(pos, 8);
        return [Number(view.getBigInt64(pos, true)), pos + 8];
      default:
        throw new ConfigError(`Unknown value type ${type} in binarized config`);
    }
  };
  const array = (pos: number, depth: number): [CfgValue[], number] => {
    if (depth > limits.maxDepth) throw new ConfigError('Arrays nested too deeply');
    let count: number;
    [count, pos] = compressedInt(pos);
    if (count > len) throw new ConfigError('Array length exceeds file size');
    const out: CfgValue[] = [];
    for (let k = 0; k < count; k++) {
      need(pos, 1);
      const t = bytes[pos++];
      if (t === 3) {
        let inner: CfgValue[];
        [inner, pos] = array(pos, depth + 1);
        out.push(inner);
      } else {
        let v: CfgValue;
        [v, pos] = scalar(t, pos);
        out.push(v);
      }
    }
    return [out, pos];
  };
  const body = (offset: number, cls: CfgClass, depth: number) => {
    if (depth > limits.maxDepth) throw new ConfigError('Classes nested too deeply');
    if (visited.has(offset)) throw new ConfigError('Circular class reference in binarized config (damaged or protected)');
    visited.add(offset);
    let pos = offset;
    let parent: string;
    [parent, pos] = asciiz(pos);
    if (parent) cls.parent = parent;
    let count: number;
    [count, pos] = compressedInt(pos);
    for (let k = 0; k < count; k++) {
      if (++total > limits.maxEntries) throw new ConfigError('Too many entries in binarized config');
      need(pos, 1);
      const t = bytes[pos++];
      if (t === 0) {
        let name: string;
        [name, pos] = asciiz(pos);
        need(pos, 4);
        const off = view.getUint32(pos, true);
        pos += 4;
        if (off >= len) throw new ConfigError(`Class "${name}" points outside the file`);
        const child = newClass(name);
        body(off, child, depth + 1);
        cls.classes.push(child);
      } else if (t === 1) {
        need(pos, 1);
        const sub = bytes[pos++];
        let name: string;
        [name, pos] = asciiz(pos);
        let v: CfgValue;
        [v, pos] = scalar(sub, pos);
        cls.props[name] = v;
      } else if (t === 2 || t === 5) {
        if (t === 5) {
          need(pos, 4);
          pos += 4; // append flag
        }
        let name: string;
        [name, pos] = asciiz(pos);
        let v: CfgValue[];
        [v, pos] = array(pos, 0);
        cls.props[name] = v;
      } else if (t === 3 || t === 4) {
        let name: string;
        [name, pos] = asciiz(pos);
        const c = newClass(name);
        if (t === 3) c.extern = true;
        else c.deleted = true;
        cls.classes.push(c);
      } else throw new ConfigError(`Unknown entry type ${t} in binarized config`);
    }
  };
  need(0, 16);
  const root = newClass('');
  body(16, root, 0);
  return root;
}

/** Encoder for tests / fixtures. */
export function encodeRap(root: CfgClass): Uint8Array {
  const enc = new TextEncoder();
  const buf: number[] = [];
  const asciiz = (s: string) => buf.push(...enc.encode(s), 0);
  const u32At = (pos: number, n: number) => {
    buf[pos] = n & 0xff;
    buf[pos + 1] = (n >>> 8) & 0xff;
    buf[pos + 2] = (n >>> 16) & 0xff;
    buf[pos + 3] = (n >>> 24) & 0xff;
  };
  const cint = (n: number) => {
    do {
      let b = n & 0x7f;
      n = Math.floor(n / 128);
      if (n) b |= 0x80;
      buf.push(b);
    } while (n);
  };
  const scalar = (v: string | number) => {
    if (typeof v === 'string') {
      buf.push(0);
      asciiz(v);
    } else if (Number.isInteger(v)) {
      buf.push(2);
      const d = new DataView(new ArrayBuffer(4));
      d.setInt32(0, v, true);
      buf.push(...new Uint8Array(d.buffer));
    } else {
      buf.push(1);
      const d = new DataView(new ArrayBuffer(4));
      d.setFloat32(0, v, true);
      buf.push(...new Uint8Array(d.buffer));
    }
  };
  const arr = (a: CfgValue[]) => {
    cint(a.length);
    for (const v of a) {
      if (Array.isArray(v)) {
        buf.push(3);
        arr(v);
      } else scalar(v);
    }
  };
  const writeBody = (c: CfgClass) => {
    asciiz(c.parent ?? '');
    const props = Object.entries(c.props);
    cint(props.length + c.classes.length);
    const pending: [number, CfgClass][] = [];
    for (const [k, v] of props) {
      if (Array.isArray(v)) {
        buf.push(2);
        asciiz(k);
        arr(v);
      } else {
        const sub = typeof v === 'string' ? 0 : Number.isInteger(v) ? 2 : 1;
        buf.push(1, sub);
        asciiz(k);
        if (typeof v === 'string') asciiz(v);
        else {
          const d = new DataView(new ArrayBuffer(4));
          if (sub === 2) d.setInt32(0, v, true);
          else d.setFloat32(0, v, true);
          buf.push(...new Uint8Array(d.buffer));
        }
      }
    }
    for (const k of c.classes) {
      if (k.extern || k.deleted) {
        buf.push(k.extern ? 3 : 4);
        asciiz(k.name);
      } else {
        buf.push(0);
        asciiz(k.name);
        pending.push([buf.length, k]);
        buf.push(0, 0, 0, 0);
      }
    }
    for (const [pos, k] of pending) {
      u32At(pos, buf.length);
      writeBody(k);
    }
  };
  buf.push(0, 0x72, 0x61, 0x50, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0);
  writeBody(root);
  u32At(12, buf.length); // enum offset (no enums)
  buf.push(0, 0, 0, 0);
  return new Uint8Array(buf);
}

/* ===================== Text config (config.cpp) ===================== */

export interface CppParseOptions {
  /** Resolve #include "path" relative to the including file. Return undefined if unavailable. */
  resolveInclude?: (path: string, from: string) => string | undefined;
  fileName?: string;
  maxDepth?: number;
}

export interface CppParseResult {
  root: CfgClass;
  warnings: string[];
}

/** Lightweight preprocessor: comments, #include, object-like #define, #ifdef/#ifndef/#else/#endif. */
export function preprocess(src: string, opts: CppParseOptions, warnings: string[], depth = 0, defines = new Map<string, string>()): string {
  if (depth > 16) {
    warnings.push('#include nesting is too deep; stopped expanding includes');
    return '';
  }
  // Strip comments while respecting strings
  let out = '';
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === '"') {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') j += 2;
          else break;
        } else if (src[j] === '\n') break;
        else j++;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const chunk = src.slice(i, end === -1 ? src.length : end + 2);
      out += chunk.replace(/[^\n]/g, '');
      i = end === -1 ? src.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  // Join line continuations
  out = out.replace(/\\\r?\n/g, ' ');
  const lines = out.split(/\r?\n/);
  const result: string[] = [];
  const cond: boolean[] = [];
  const active = () => cond.every(Boolean);
  let skippedFnMacro = false;
  for (const line of lines) {
    const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
    if (!m) {
      if (!active()) continue;
      result.push(defines.size ? expandDefines(line, defines) : line);
      continue;
    }
    const [, dir, rest] = m;
    if (dir === 'ifdef') cond.push(defines.has(rest.trim()));
    else if (dir === 'ifndef') cond.push(!defines.has(rest.trim()));
    else if (dir === 'if') cond.push(true);
    else if (dir === 'else') cond.push(!cond.pop());
    else if (dir === 'endif') cond.pop();
    else if (!active()) continue;
    else if (dir === 'define') {
      const dm = /^(\w+)(\([^)]*\))?\s*(.*)$/.exec(rest);
      if (dm) {
        if (dm[2]) skippedFnMacro = true;
        else defines.set(dm[1], dm[3]);
      }
    } else if (dir === 'undef') defines.delete(rest.trim());
    else if (dir === 'include') {
      const im = /^["<]([^">]+)[">]/.exec(rest.trim());
      if (!im) continue;
      const inc = opts.resolveInclude?.(im[1], opts.fileName ?? '');
      if (inc === undefined) warnings.push(`#include "${im[1]}" could not be resolved inside this PBO; its contents were skipped`);
      else result.push(preprocess(inc, opts, warnings, depth + 1, defines));
    }
  }
  if (skippedFnMacro) warnings.push('Function-like #define macros are not expanded; values that use them may be incomplete');
  return result.join('\n');
}

function expandDefines(line: string, defines: Map<string, string>): string {
  return line.replace(/\b[A-Za-z_]\w*\b/g, (w) => defines.get(w) ?? w);
}

type Tok = { t: 'id' | 'str' | 'num' | 'sym'; v: string; line: number };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let line = 1;
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c <= ' ') {
      i++;
      continue;
    }
    if (c === '"') {
      let j = i + 1,
        s = '';
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            s += '"';
            j += 2;
            continue;
          }
          break;
        }
        if (src[j] === '\n') line++;
        s += src[j++];
      }
      toks.push({ t: 'str', v: s, line });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /\w/.test(src[j])) j++;
      toks.push({ t: 'id', v: src.slice(i, j), line });
      i = j;
      continue;
    }
    if (/[0-9.\-]/.test(c)) {
      const m = /^-?(0x[0-9a-fA-F]+|\d*\.?\d+(?:[eE][-+]?\d+)?)/.exec(src.slice(i, i + 40));
      if (m && m[0] !== '-') {
        toks.push({ t: 'num', v: m[0], line });
        i += m[0].length;
        continue;
      }
    }
    if (c === '+' && src[i + 1] === '=') {
      toks.push({ t: 'sym', v: '+=', line });
      i += 2;
      continue;
    }
    toks.push({ t: 'sym', v: c, line });
    i++;
  }
  return toks;
}

export function parseConfigCpp(src: string, opts: CppParseOptions = {}): CppParseResult {
  const warnings: string[] = [];
  const pre = preprocess(src, opts, warnings);
  const toks = tokenize(pre);
  let p = 0;
  const maxDepth = opts.maxDepth ?? 64;
  const peek = (o = 0) => toks[p + o];
  const err = (msg: string): never => {
    throw new ConfigError(`${opts.fileName ?? 'config.cpp'} line ${peek()?.line ?? '?'}: ${msg}`);
  };
  const expectSym = (v: string) => {
    const t = toks[p];
    if (!t || t.t !== 'sym' || t.v !== v) err(`expected "${v}" but found "${t?.v ?? 'end of file'}"`);
    p++;
  };
  const optSemi = () => {
    if (peek()?.t === 'sym' && peek().v === ';') p++;
  };
  const toValue = (t: Tok): CfgValue => {
    if (t.t === 'num') return t.v.startsWith('0x') || t.v.startsWith('-0x') ? parseInt(t.v, 16) : parseFloat(t.v);
    return t.v;
  };
  // A raw scalar may be a bare expression; collect tokens until a terminator.
  const readScalar = (terms: string[]): CfgValue => {
    const start = p;
    while (p < toks.length && !(toks[p].t === 'sym' && terms.includes(toks[p].v))) p++;
    const span = toks.slice(start, p);
    if (span.length === 1) return toValue(span[0]);
    return span.map((t) => (t.t === 'str' ? `"${t.v}"` : t.v)).join(' ');
  };
  const readArray = (depth: number): CfgValue[] => {
    if (depth > maxDepth) err('arrays nested too deeply');
    expectSym('{');
    const out: CfgValue[] = [];
    while (p < toks.length) {
      const t = peek();
      if (t.t === 'sym' && t.v === '}') {
        p++;
        return out;
      }
      if (t.t === 'sym' && t.v === ',') {
        p++;
        continue;
      }
      if (t.t === 'sym' && t.v === '{') out.push(readArray(depth + 1));
      else out.push(readScalar([',', '}']));
    }
    return err('unterminated array');
  };
  const readBody = (cls: CfgClass, depth: number, top: boolean) => {
    if (depth > maxDepth) err('classes nested too deeply');
    while (p < toks.length) {
      const t = peek();
      if (t.t === 'sym' && t.v === '}') {
        if (top) err('unexpected "}"');
        p++;
        optSemi();
        return;
      }
      if (t.t === 'sym' && t.v === ';') {
        p++;
        continue;
      }
      if (t.t === 'id' && t.v === 'class') {
        p++;
        const nameTok = toks[p++];
        if (!nameTok || nameTok.t !== 'id') err('expected a class name');
        const c = newClass(nameTok.v);
        if (peek()?.t === 'sym' && peek().v === ':') {
          p++;
          const par = toks[p++];
          if (!par || par.t !== 'id') err(`expected a parent class name after "class ${nameTok.v} :"`);
          c.parent = par.v;
        }
        if (peek()?.t === 'sym' && peek().v === '{') {
          p++;
          readBody(c, depth + 1, false);
        } else {
          c.extern = true;
          optSemi();
        }
        cls.classes.push(c);
        continue;
      }
      if (t.t === 'id' && t.v === 'delete') {
        p++;
        const nameTok = toks[p++];
        const c = newClass(nameTok?.v ?? '');
        c.deleted = true;
        cls.classes.push(c);
        optSemi();
        continue;
      }
      if (t.t === 'id' && t.v === 'enum') {
        // skip enum { ... };
        while (p < toks.length && !(toks[p].t === 'sym' && toks[p].v === '}')) p++;
        p++;
        optSemi();
        continue;
      }
      if (t.t === 'id') {
        const name = t.v;
        p++;
        let isArray = false;
        if (peek()?.t === 'sym' && peek().v === '[') {
          p++;
          expectSym(']');
          isArray = true;
        }
        const op = toks[p++];
        if (!op || op.t !== 'sym' || (op.v !== '=' && op.v !== '+=')) err(`expected "=" after "${name}"`);
        if (isArray || (peek()?.t === 'sym' && peek().v === '{')) {
          const arr = peek()?.t === 'sym' && peek().v === '{' ? readArray(0) : [readScalar([';'])];
          if (op.v === '+=' && Array.isArray(cls.props[name])) cls.props[name] = [...(cls.props[name] as CfgValue[]), ...arr];
          else cls.props[name] = arr;
        } else cls.props[name] = readScalar([';', '}']);
        optSemi();
        continue;
      }
      // Unknown token: skip it to stay resilient (e.g. stray macro remnants)
      p++;
    }
    if (!top) err(`class "${cls.name}" is missing its closing "}"`);
  };
  const root = newClass('');
  readBody(root, 0, true);
  return { root, warnings };
}
