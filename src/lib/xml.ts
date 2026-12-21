/**
 * Small, strict, security-focused XML parser.
 *
 * Why not DOMParser? It is unavailable in Web Workers and Node tests, it does not
 * report line numbers consistently across browsers, and we want hard guarantees:
 *  - DOCTYPE declarations are rejected, so no internal or external entities and
 *    no "billion laughs" expansion can ever happen.
 *  - Only the five predefined entities and numeric character references are decoded.
 *  - Nesting depth and document size are bounded.
 * Every node records the line/column it started on so the validator can point at it.
 */

export interface XAttr {
  name: string;
  value: string;
}
export interface XElement {
  kind: 'element';
  name: string;
  attrs: XAttr[];
  children: XNode[];
  line: number;
  col: number;
}
export interface XText {
  kind: 'text';
  value: string;
  line: number;
}
export interface XComment {
  kind: 'comment';
  value: string;
  line: number;
}
export type XNode = XElement | XText | XComment;

export interface XmlError {
  message: string;
  line: number;
  col: number;
}

export interface XmlParseResult {
  root: XElement | null;
  /** Comments appearing before the root element. */
  leading: XComment[];
  error: XmlError | null;
}

export interface XmlParseOptions {
  maxDepth?: number;
  maxLength?: number;
}

const NAME_START = /[A-Za-z_:\u00C0-\uFFFF]/;
const NAME_CHAR = /[A-Za-z0-9_:.\-\u00B7\u00C0-\uFFFF]/;

class XmlSyntaxError extends Error {
  constructor(message: string, public line: number, public col: number) {
    super(message);
  }
}

export function decodeEntities(raw: string, line: number, col: number): string {
  if (raw.indexOf('&') === -1) return raw;
  return raw.replace(/&([^;\s&<]*);?/g, (m, body: string) => {
    if (!m.endsWith(';')) throw new XmlSyntaxError(`Unterminated entity reference "${m}"`, line, col);
    switch (body) {
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'amp':
        return '&';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
    }
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const cp = parseInt(body.slice(2), 16);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) return String.fromCodePoint(cp);
    } else if (body.startsWith('#')) {
      const cp = parseInt(body.slice(1), 10);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) return String.fromCodePoint(cp);
    }
    throw new XmlSyntaxError(`Unknown or unsupported entity "&${body};" (custom entities are disabled for safety)`, line, col);
  });
}

export function parseXml(src: string, opts: XmlParseOptions = {}): XmlParseResult {
  const maxDepth = opts.maxDepth ?? 64;
  const maxLength = opts.maxLength ?? 64 * 1024 * 1024;
  const leading: XComment[] = [];
  if (src.length > maxLength) {
    return { root: null, leading, error: { message: `File is too large (${src.length} characters; limit ${maxLength})`, line: 1, col: 1 } };
  }
  // Strip UTF-8 BOM
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);

  let i = 0;
  let line = 1;
  let col = 1;
  const n = src.length;

  const advance = (count: number) => {
    for (let k = 0; k < count && i < n; k++) {
      if (src.charCodeAt(i) === 10) {
        line++;
        col = 1;
      } else col++;
      i++;
    }
  };
  const fail = (msg: string, l = line, c = col): never => {
    throw new XmlSyntaxError(msg, l, c);
  };
  const skipWs = () => {
    while (i < n) {
      const c = src.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) advance(1);
      else break;
    }
  };
  const readName = (): string => {
    if (i >= n || !NAME_START.test(src[i])) fail(`Expected a name but found "${src[i] ?? 'end of file'}"`);
    const start = i;
    while (i < n && NAME_CHAR.test(src[i])) advance(1);
    return src.slice(start, i);
  };
  const readUntil = (term: string, what: string): string => {
    const idx = src.indexOf(term, i);
    if (idx === -1) fail(`Unterminated ${what}`);
    const s = src.slice(i, idx);
    advance(idx - i + term.length);
    return s;
  };

  let root: XElement | null = null;
  const stack: XElement[] = [];

  try {
    while (i < n) {
      if (src[i] === '<') {
        const sl = line,
          sc = col;
        if (src.startsWith('<?', i)) {
          advance(2);
          readUntil('?>', 'processing instruction');
          continue;
        }
        if (src.startsWith('<!--', i)) {
          advance(4);
          const body = readUntil('-->', 'comment');
          const node: XComment = { kind: 'comment', value: body, line: sl };
          if (stack.length) stack[stack.length - 1].children.push(node);
          else if (!root) leading.push(node);
          continue;
        }
        if (src.startsWith('<![CDATA[', i)) {
          if (!stack.length) fail('CDATA section outside the root element');
          advance(9);
          const body = readUntil(']]>', 'CDATA section');
          stack[stack.length - 1].children.push({ kind: 'text', value: body, line: sl });
          continue;
        }
        if (src.startsWith('<!DOCTYPE', i) || src.startsWith('<!doctype', i)) {
          fail('DOCTYPE declarations are not allowed (entity processing is disabled for safety)');
        }
        if (src.startsWith('<!', i)) fail('Unsupported markup declaration');
        if (src.startsWith('</', i)) {
          advance(2);
          const name = readName();
          skipWs();
          if (src[i] !== '>') fail(`Expected ">" to close </${name}`);
          advance(1);
          const open = stack.pop();
          if (!open) fail(`Closing tag </${name}> has no matching opening tag`, sl, sc);
          if (open!.name !== name)
            fail(`Mismatched closing tag: expected </${open!.name}> (opened on line ${open!.line}) but found </${name}>`, sl, sc);
          continue;
        }
        // Start tag
        advance(1);
        const name = readName();
        const el: XElement = { kind: 'element', name, attrs: [], children: [], line: sl, col: sc };
        const seen = new Set<string>();
        for (;;) {
          const hadWs = /\s/.test(src[i] ?? '');
          skipWs();
          if (i >= n) fail(`Unclosed start tag <${name}>`, sl, sc);
          if (src[i] === '>' || src.startsWith('/>', i)) break;
          if (!hadWs) fail(`Expected whitespace between attributes in <${name}>`);
          const al = line,
            ac = col;
          const an = readName();
          skipWs();
          if (src[i] !== '=') fail(`Attribute "${an}" in <${name}> is missing "="`);
          advance(1);
          skipWs();
          const q = src[i];
          if (q !== '"' && q !== "'") fail(`Attribute "${an}" in <${name}> must be quoted`);
          advance(1);
          const raw = readUntil(q, `attribute value for "${an}"`);
          if (raw.includes('<')) fail(`Attribute "${an}" contains a raw "<" character`, al, ac);
          if (seen.has(an)) fail(`Duplicate attribute "${an}" in <${name}>`, al, ac);
          seen.add(an);
          el.attrs.push({ name: an, value: decodeEntities(raw, al, ac) });
        }
        const selfClose = src.startsWith('/>', i);
        advance(selfClose ? 2 : 1);
        if (stack.length) stack[stack.length - 1].children.push(el);
        else {
          if (root) fail(`Only one root element is allowed; found a second root <${name}>`, sl, sc);
          root = el;
        }
        if (!selfClose) {
          if (stack.length >= maxDepth) fail(`Elements are nested too deeply (limit ${maxDepth})`, sl, sc);
          stack.push(el);
        }
        continue;
      }
      // Text
      const tl = line,
        tc = col;
      const next = src.indexOf('<', i);
      const end = next === -1 ? n : next;
      const raw = src.slice(i, end);
      advance(end - i);
      if (!stack.length) {
        if (raw.trim()) fail(`Text "${raw.trim().slice(0, 30)}" found outside the root element`, tl, tc);
        continue;
      }
      if (raw.includes(']]>')) fail('The sequence "]]>" is not allowed in text', tl, tc);
      stack[stack.length - 1].children.push({ kind: 'text', value: decodeEntities(raw, tl, tc), line: tl });
    }
    if (stack.length) {
      const open = stack[stack.length - 1];
      fail(`Unclosed element <${open.name}> opened on line ${open.line}`, open.line, open.col);
    }
    if (!root) fail('The document has no root element', 1, 1);
    return { root, leading, error: null };
  } catch (e) {
    if (e instanceof XmlSyntaxError) return { root: null, leading, error: { message: e.message, line: e.line, col: e.col } };
    throw e;
  }
}

export function attr(el: XElement, name: string): string | undefined {
  for (const a of el.attrs) if (a.name === name) return a.value;
  return undefined;
}

export function childElements(el: XElement, name?: string): XElement[] {
  const out: XElement[] = [];
  for (const c of el.children) if (c.kind === 'element' && (!name || c.name === name)) out.push(c);
  return out;
}

export function textContent(el: XElement): string {
  let s = '';
  for (const c of el.children) {
    if (c.kind === 'text') s += c.value;
    else if (c.kind === 'element') s += textContent(c);
  }
  return s;
}

export function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Serialize an arbitrary element back to XML (used to preserve unknown elements). */
export function serializeElement(el: XElement, indent: string, step = '    '): string {
  const attrs = el.attrs.map((a) => ` ${a.name}="${escapeAttr(a.value)}"`).join('');
  const kids = el.children.filter((c) => !(c.kind === 'text' && !c.value.trim()));
  if (!kids.length) return `${indent}<${el.name}${attrs}/>`;
  if (kids.length === 1 && kids[0].kind === 'text') return `${indent}<${el.name}${attrs}>${escapeText(kids[0].value.trim())}</${el.name}>`;
  const inner = kids
    .map((c) =>
      c.kind === 'element'
        ? serializeElement(c, indent + step, step)
        : c.kind === 'comment'
          ? `${indent + step}<!--${c.value}-->`
          : `${indent + step}${escapeText(c.value.trim())}`,
    )
    .join('\n');
  return `${indent}<${el.name}${attrs}>\n${inner}\n${indent}</${el.name}>`;
}
