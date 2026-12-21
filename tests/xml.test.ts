import { describe, expect, it } from 'vitest';
import { parseXml } from '../src/lib/xml';

describe('xml parser', () => {
  it('parses elements, attributes and line numbers', () => {
    const r = parseXml('<?xml version="1.0"?>\n<a x="1">\n  <b y="&lt;&amp;"/>\n</a>');
    expect(r.error).toBeNull();
    expect(r.root!.name).toBe('a');
    const b = r.root!.children.find((c) => c.kind === 'element')!;
    expect(b.kind === 'element' && b.attrs[0].value).toBe('<&');
    expect(b.line).toBe(3);
  });
  it('rejects DOCTYPE / entities (XXE and billion laughs)', () => {
    const xxe = '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>';
    expect(parseXml(xxe).error?.message).toMatch(/DOCTYPE/);
    expect(parseXml('<r>&custom;</r>').error?.message).toMatch(/entity/i);
  });
  it('reports mismatched and unclosed tags with lines', () => {
    const r = parseXml('<types>\n<type name="a">\n</types>');
    expect(r.error?.message).toMatch(/Mismatched/);
    expect(r.error?.line).toBe(3);
    expect(parseXml('<a><b></b>').error?.message).toMatch(/Unclosed/);
  });
  it('rejects duplicate attributes, unquoted attrs and multiple roots', () => {
    expect(parseXml('<a x="1" x="2"/>').error?.message).toMatch(/Duplicate attribute/);
    expect(parseXml('<a x=1/>').error?.message).toMatch(/quoted/);
    expect(parseXml('<a/><b/>').error?.message).toMatch(/one root/);
  });
  it('limits nesting depth', () => {
    const deep = '<a>'.repeat(100) + '</a>'.repeat(100);
    expect(parseXml(deep, { maxDepth: 50 }).error?.message).toMatch(/nested too deeply/);
  });
});
