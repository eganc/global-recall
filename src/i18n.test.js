import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { norm, findMatch } from './core.js';
import * as I from './i18n.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = join(__dirname, '..');
const HTML = readFileSync(join(REPO, 'play.html'), 'utf8');
const RAW = eval(HTML.match(/const RAW = (\[[\s\S]*?\n\]);/)[1]);
const CAPITALS_SRC = HTML.match(/const CAPITALS = (\{[\s\S]*?\n\});/)[1];
const CAPITALS = eval(`(${CAPITALS_SRC})`);
const CONTINENT = eval(`(${HTML.match(/const CONTINENT = (\{[\s\S]*?\n\});/)[1]})`);

// The game's country list, with French spellings added the way play.html does.
const build = (withFr = true) => RAW.map(([canonical, aliases]) => ({
  canonical, aliases: [...aliases, ...(withFr ? I.frAliases(canonical) : [])], named: false, feat: null,
}));

describe('play.html mirror', () => {
  it('is a verbatim copy of src/i18n.js without the exports', () => {
    const src = readFileSync(join(__dirname, 'i18n.js'), 'utf8');
    const body = src.slice(src.indexOf('export const LANGS')).replace(/^export /gm, '').trim();
    const m = HTML.match(/\/\/ ── Mirror of src\/i18n\.js[^\n]*\n([\s\S]*?)\n\/\/ ── end i18n mirror/);
    expect(m).toBeTruthy();
    expect(m[1].trim()).toBe(body);
  });
});

describe('pickLang', () => {
  it('keeps a saved choice', () => {
    expect(I.pickLang('fr', ['en-CA'])).toBe('fr');
    expect(I.pickLang('en', ['fr-CA'])).toBe('en');
  });
  it('takes the first supported browser language', () => {
    expect(I.pickLang(null, ['fr-CA', 'en-CA'])).toBe('fr');
    expect(I.pickLang(null, ['es-MX', 'fr-FR', 'en'])).toBe('fr');
    expect(I.pickLang(null, ['EN-ca'])).toBe('en');
  });
  it('falls back to English', () => {
    expect(I.pickLang('de', ['de-DE'])).toBe('en');
    expect(I.pickLang(undefined, undefined)).toBe('en');
  });
});

describe('strings', () => {
  it('French has every English key, and no placeholder English lacks', () => {
    // French may drop one (the Pin Drop rule says "le bon pays" rather than
    // naming it, which would need an article).
    const vars = s => (typeof s === 'object' ? s.other : s).match(/\{\w+\}/g)?.sort() || [];
    for (const [k, en] of Object.entries(I.STRINGS.en)) {
      expect(I.STRINGS.fr[k], k).toBeDefined();
      for (const v of vars(I.STRINGS.fr[k])) expect(vars(en), k).toContain(v);
    }
    expect(Object.keys(I.STRINGS.fr).sort()).toEqual(Object.keys(I.STRINGS.en).sort());
  });
  it('fills placeholders and plurals', () => {
    expect(I.translate('en', 'hud.left', { n: 3 })).toBe('3 left');
    expect(I.translate('fr', 'home.days', { n: 1 })).toBe('🔥 1 JOUR');
    expect(I.translate('fr', 'home.days', { n: 2 })).toBe('🔥 2 JOURS');
    expect(I.translate('en', 'home.days', { n: 1 })).toBe('🔥 1 DAY');
    expect(I.translate('en', 'home.days', { n: 0 })).toBe('🔥 0 DAYS');
    expect(I.translate('fr', 'nope')).toBe('nope');
  });
  it('ordinals', () => {
    expect([1, 2, 3, 11, 22].map(n => I.ordinalIn('en', n))).toEqual(['1st', '2nd', '3rd', '11th', '22nd']);
    expect([1, 2, 21].map(n => I.ordinalIn('fr', n))).toEqual(['1er', '2e', '21e']);
  });
});

describe('French country data', () => {
  it('names every one of the 200 and nothing else', () => {
    expect(Object.keys(I.FR_NAMES).sort()).toEqual(RAW.map(r => r[0]).sort());
  });
  it('capitals and continents point at real entries', () => {
    for (const k of Object.keys(I.FR_CAPITALS)) expect(CAPITALS[k], k).toBeDefined();
    for (const v of new Set(Object.values(CONTINENT))) {
      if (['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania'].includes(v)) {
        expect(I.FR_CONTINENTS[v], v).toBeDefined();
      }
    }
  });
  it('accepts hyphenated names typed with spaces', () => {
    expect(I.frAliases('Saint Vincent and the Grenadines')).toContain('Saint Vincent et les Grenadines');
  });
});

describe('matching with French names added', () => {
  it('every English and French name finds its own country, wherever it sits in the list', () => {
    // Put the owner last: no other country's name, exact or within the typo
    // allowance, may claim this one first. A handful of English long forms
    // already collide this way ("Republic of Malta" vs "Republic of Mali")
    // and only bite in that artificial order; French must add none.
    const clashes = (all) => {
      const wrong = [];
      for (const c of all) {
        const order = [...all.filter(x => x !== c), c];
        for (const n of [c.canonical, ...c.aliases]) {
          if (norm(n).length < 3) continue;
          const hit = findMatch(n, order);
          if (hit !== c) wrong.push(`${n} → ${hit && hit.canonical} (want ${c.canonical})`);
        }
      }
      return wrong;
    };
    const before = new Set(clashes(build(false)));
    expect(clashes(build()).filter(w => !before.has(w))).toEqual([]);
  });
  it('French typos are forgiven like English ones', () => {
    const all = build();
    expect(findMatch('allemagne', all).canonical).toBe('Germany');
    expect(findMatch('Allemangne', all).canonical).toBe('Germany');
    expect(findMatch('etats unis', all).canonical).toBe('United States');
    expect(findMatch('Cote d’Ivoire', all).canonical).toBe('Ivory Coast');
    expect(findMatch('Republique democratique du Congo', all).canonical).toBe('DR Congo');
  });
  it('does not change which map shape a country links to', () => {
    const G = JSON.parse(readFileSync(join(REPO, 'test-fixtures', 'ne_50m_admin_0_countries.geojson'), 'utf8'));
    const byKey = {};
    for (const f of G.features) for (const k of ['ADMIN', 'NAME', 'NAME_LONG', 'FORMAL_EN', 'NAME_ALT']) {
      const v = f.properties[k]; if (v && v !== '-99') byKey[norm(v)] = f;
    }
    const link = names => { for (const n of names) if (byKey[norm(n)]) return byKey[norm(n)]; return null; };
    const moved = [];
    for (const [canonical, aliases] of RAW) {
      const before = link([canonical, ...aliases]);
      const after = link([canonical, ...aliases, ...I.frAliases(canonical)]);
      if (before !== after) moved.push(canonical);
    }
    expect(moved).toEqual([]);
  });
});
