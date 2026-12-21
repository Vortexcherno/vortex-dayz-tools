/** cfglimitsdefinition(.user).xml parsing, shared by the app and the update scripts. */
import { attr, childElements, parseXml } from './xml';

export interface UserDefinition {
  name: string;
  members: string[];
}

export type VerificationStatus = 'verified' | 'user-imported' | 'outdated' | 'unverified' | 'missing';

export interface MapDefinitions {
  categories: string[];
  tags: string[];
  usages: string[];
  values: string[];
  userUsages: UserDefinition[];
  userValues: UserDefinition[];
}

export interface LimitsImport {
  categories: string[];
  tags: string[];
  usages: string[];
  values: string[];
  userUsages: UserDefinition[];
  userValues: UserDefinition[];
  kind: 'limits' | 'user' | 'mixed';
  errors: string[];
}

/** Parse cfglimitsdefinition.xml (<lists>) or cfglimitsdefinitionuser.xml (<user_lists>). */
export function parseLimitsDefinition(src: string): LimitsImport {
  const out: LimitsImport = { categories: [], tags: [], usages: [], values: [], userUsages: [], userValues: [], kind: 'limits', errors: [] };
  const res = parseXml(src);
  if (res.error || !res.root) {
    out.errors.push(res.error ? `Line ${res.error.line}: ${res.error.message}` : 'Empty document');
    return out;
  }
  const root = res.root;
  const pushUnique = (arr: string[], v?: string) => {
    if (v && !arr.includes(v)) arr.push(v);
  };
  if (root.name === 'lists') {
    for (const sec of childElements(root)) {
      const items = childElements(sec);
      if (sec.name === 'categories') items.forEach((c) => pushUnique(out.categories, attr(c, 'name')));
      else if (sec.name === 'tags') items.forEach((c) => pushUnique(out.tags, attr(c, 'name')));
      else if (sec.name === 'usageflags') items.forEach((c) => pushUnique(out.usages, attr(c, 'name')));
      else if (sec.name === 'valueflags') items.forEach((c) => pushUnique(out.values, attr(c, 'name')));
    }
  } else if (root.name === 'user_lists') {
    out.kind = 'user';
    for (const sec of childElements(root)) {
      const target = sec.name === 'usageflags' ? out.userUsages : sec.name === 'valueflags' ? out.userValues : null;
      if (!target) continue;
      for (const u of childElements(sec, 'user')) {
        const name = attr(u, 'name');
        if (!name) continue;
        target.push({ name, members: childElements(u).map((m) => attr(m, 'name') ?? '').filter(Boolean) });
      }
    }
  } else {
    out.errors.push(`Expected a <lists> (cfglimitsdefinition.xml) or <user_lists> (cfglimitsdefinitionuser.xml) root element, found <${root.name}>`);
  }
  return out;
}

