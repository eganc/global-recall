import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fetchText, loadWithRetry } from './load.js';
import { VENDOR } from '../scripts/vendor.mjs';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const HTML = read('../play.html');
const waits = [0, 1, 1, 1];

describe('play.html', () => {
  it('has a verbatim copy of src/load.js without the exports', () => {
    const src = read('./load.js');
    const body = src.slice(src.indexOf('export const LOAD_WAITS')).replace(/^export /gm, '').trim();
    const m = HTML.match(/\/\/ ── Mirror of src\/load\.js[^\n]*\n([\s\S]*?)\n\/\/ ── end load mirror/);
    expect(m).toBeTruthy();
    expect(m[1].trim()).toBe(body);
  });
  it('and sw.js ask for the files scripts/vendor.mjs builds', () => {
    const sw = read('../sw.js');
    for (const f of VENDOR) {
      expect(HTML).toContain(`'/vendor/${f.name}'`);
      expect(sw).toContain(`'/vendor/${f.name}'`);
    }
  });
});

describe('loadWithRetry', () => {
  it('stops at the first copy that works', async () => {
    const seen = [];
    const got = await loadWithRetry('own', 'cdn', async (u) => {
      seen.push(u);
      if (seen.length < 3) throw new Error('dropped');
      return u;
    }, { waits });
    expect(got).toBe('cdn');
    expect(seen).toEqual(['own', 'own', 'cdn']);
  });
  it('reports each retry, then throws the last error', async () => {
    const retries = [];
    await expect(loadWithRetry('own', 'cdn', async (u, i) => { throw new Error(`no ${i}`); },
      { waits, onRetry: i => retries.push(i) })).rejects.toThrow('no 3');
    expect(retries).toEqual([1, 2, 3]);
  });
});

describe('fetchText', () => {
  const chunks = (parts, gap, end = true) => new Response(new ReadableStream({
    async start(c) {
      for (const p of parts) { await new Promise(r => setTimeout(r, gap)); c.enqueue(p); }
      if (end) c.close();
    },
  }));
  const e = new TextEncoder().encode('é');

  it('joins the pieces, even with a character split across two', async () => {
    expect(await fetchText('x', { fetchFn: async () => chunks([e.slice(0, 1), e.slice(1)], 1) })).toBe('é');
  });
  it('lets a slow download finish as long as it keeps moving', async () => {
    const fetchFn = async () => chunks([e, e, e, e, e, e], 40);
    expect(await fetchText('x', { stallMs: 150, fetchFn })).toBe('éééééé');
  });
  it('gives up on one that goes quiet, before or after it starts', async () => {
    await expect(fetchText('x', { stallMs: 20, fetchFn: () => new Promise(() => {}) })).rejects.toThrow('stalled');
    await expect(fetchText('x', { stallMs: 20, fetchFn: async () => chunks([e], 1, false) })).rejects.toThrow('stalled');
  });
  it('treats an error page as a failure', async () => {
    await expect(fetchText('x', { fetchFn: async () => new Response('no', { status: 503 }) })).rejects.toThrow('503');
  });
});
