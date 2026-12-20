import { describe, it, expect } from 'vitest';
import { postDaily, handleSocial, handleAtprotoDid } from './social.js';
import { fakeD1 } from './test-d1.js';

const NOW = Date.UTC(2026, 11, 19, 13); // Daily #222

// A stand-in for the Bluesky API that records every call.
function fakeBsky({ feed = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop();
    calls.push({ name, init, url });
    const reply = {
      'com.atproto.server.createSession': { accessJwt: 'jwt', did: 'did:plc:test' },
      'app.bsky.feed.getAuthorFeed': { feed },
      'com.atproto.repo.uploadBlob': { blob: { $type: 'blob', ref: { $link: 'b' }, mimeType: 'image/jpeg', size: 3 } },
      'com.atproto.repo.createRecord': { uri: 'at://did:plc:test/app.bsky.feed.post/1' },
    }[name];
    return new Response(JSON.stringify(reply), { status: reply ? 200 : 400 });
  };
  return { calls, fetchImpl };
}
// Assets: the card always; a map only for the days listed.
const assets = (mapDays = [222]) => ({ fetch: async req => {
  const path = new URL(req.url).pathname;
  if (path === '/icons/social-card.jpg') return new Response(new Uint8Array([1, 2, 3]));
  const m = /^\/social\/(\d+)\.png$/.exec(path);
  if (m && mapDays.includes(Number(m[1]))) return new Response(new Uint8Array([4, 5, 6]));
  return new Response('Not found', { status: 404 });
} });
const ASSETS = assets();
const ENV = { BSKY_DID: 'did:plc:test', BSKY_APP_PASSWORD: 'xxxx-xxxx-xxxx-xxxx', ASSETS };

describe('daily Bluesky post', () => {
  it('does nothing until both secrets are set', async () => {
    const { calls, fetchImpl } = fakeBsky();
    expect(await postDaily({ ASSETS }, NOW, fetchImpl)).toEqual({ skipped: 'not configured' });
    expect(await postDaily({ BSKY_DID: 'did:plc:test', ASSETS }, NOW, fetchImpl)).toEqual({ skipped: 'not configured' });
    expect(calls).toEqual([]);
  });

  it('signs in and posts a link card whose picture is the day\'s map', async () => {
    const { calls, fetchImpl } = fakeBsky();
    expect(await postDaily(ENV, NOW, fetchImpl)).toEqual({ posted: 'at://did:plc:test/app.bsky.feed.post/1', day: 222 });
    expect(calls.map(c => c.name)).toEqual([
      'com.atproto.server.createSession', 'app.bsky.feed.getAuthorFeed',
      'com.atproto.repo.uploadBlob', 'com.atproto.repo.createRecord',
    ]);
    expect(calls[2].init.headers['Content-Type']).toBe('image/png');
    const { record } = JSON.parse(calls[3].init.body);
    expect(record.text.startsWith('📍 Daily #222 starts with Trinidad and Tobago.')).toBe(true);
    expect(record.text).not.toContain('Yesterday');
    expect(record.embed.$type).toBe('app.bsky.embed.external');
    expect(record.embed.external.uri).toBe('https://globalrecall.app/');
    expect(record.embed.external.title).toBe('Global Recall · Daily #222');
    expect(record.embed.external.thumb.mimeType).toBe('image/jpeg'); // the fake API's blob
    expect(record.facets.map(f => f.features[0].tag)).toEqual(['geography', 'dailygame']);
  });

  it('uses the plain card picture when the deploy has no map for the day', async () => {
    const { calls, fetchImpl } = fakeBsky();
    expect((await postDaily({ ...ENV, ASSETS: assets([]) }, NOW, fetchImpl)).posted).toBeTruthy();
    expect(calls.map(c => c.name)).toEqual([
      'com.atproto.server.createSession', 'app.bsky.feed.getAuthorFeed',
      'com.atproto.repo.uploadBlob', 'com.atproto.repo.createRecord',
    ]);
    expect(JSON.parse(calls[0].init.body)).toEqual({ identifier: 'did:plc:test', password: 'xxxx-xxxx-xxxx-xxxx' });
    expect(calls[2].init.headers['Content-Type']).toBe('image/jpeg');
    const { record } = JSON.parse(calls[3].init.body);
    expect(record.embed.external.uri).toBe('https://globalrecall.app/');
    expect(calls[3].init.headers.Authorization).toBe('Bearer jwt');
  });

  it('never posts the same day twice', async () => {
    const mine = { post: { author: { did: 'did:plc:test' }, record: { text: '📍 Daily #222 is up. …' } } };
    const { calls, fetchImpl } = fakeBsky({ feed: [mine] });
    expect(await postDaily(ENV, NOW, fetchImpl)).toEqual({ skipped: 'already posted', day: 222 });
    expect(calls.map(c => c.name)).not.toContain('com.atproto.repo.createRecord');
  });

  it('still posts, without the picture, if the card image is missing', async () => {
    const { calls, fetchImpl } = fakeBsky();
    const env = { ...ENV, ASSETS: { fetch: async () => new Response('nope', { status: 404 }) } };
    expect((await postDaily(env, NOW, fetchImpl)).posted).toBeTruthy();
    const { record } = JSON.parse(calls.at(-1).init.body);
    expect(record.embed.$type).toBe('app.bsky.embed.external');
    expect(record.embed.external.thumb).toBeUndefined();
  });

  it('throws when Bluesky refuses the sign-in, so the cron logs it', async () => {
    const fetchImpl = async () => new Response('{"error":"AuthenticationRequired"}', { status: 401 });
    await expect(postDaily(ENV, NOW, fetchImpl)).rejects.toThrow(/createSession 401/);
  });
});

describe('/api/social preview', () => {
  it('shows the next post and when it goes out', async () => {
    const text = await (await handleSocial(new Request('https://x/api/social'), { ASSETS }, Date.UTC(2026, 11, 19, 9))).text();
    expect(text.startsWith("Goes out 2026-12-19T13:00:00Z\nStats: nobody played yesterday\nCard picture: Daily #222's first question\n\n📍 Daily #222 starts with")).toBe(true);
    const later = await (await handleSocial(new Request('https://x/api/social'), { ASSETS }, Date.UTC(2026, 11, 19, 14))).text();
    expect(later).toContain('No picture rendered for this day');
    expect(later).toContain('Daily #223 starts with');
  });
  it('fakes yesterday\'s board on request, to show each tier', async () => {
    const few = await (await handleSocial(new Request('https://x/api/social?day=230&players=3'))).text();
    expect(few).toContain('FAKE Stats: 3 played yesterday (short stats)');
    expect(few).toContain("Yesterday's top score was");
    const many = await (await handleSocial(new Request('https://x/api/social?day=230&players=60'))).text();
    expect(many).toContain('Yesterday 60 players averaged');
  });
  it('reads yesterday\'s World board from D1 for the stats', async () => {
    const DB = fakeD1();
    const ins = DB.sqlite.prepare(`INSERT INTO board_scores (board, kind, day, member, name, points, score, total, ms, pins)
      VALUES (?, 'pin100', ?, ?, 'x', ?, 0, 1000, 1, ?)`);
    ins.run('world', 221, 'a000000000000001', 700, '100,100,100,100,100,100,100,0,0,100');
    ins.run('world', 221, 'a000000000000002', 400, '');
    ins.run('ABCD', 221, 'a000000000000003', 990, '');     // a friend board: not counted
    ins.run('world', 220, 'a000000000000004', 980, '');    // two days back: not counted
    const text = await (await handleSocial(new Request('https://x/api/social'), { DB }, Date.UTC(2026, 11, 19, 9))).text();
    expect(text).toContain('Stats: 2 played yesterday (short stats)');
    expect(text).toContain("Yesterday's top score was 700/1,000. Toughest pin:");
  });
  it('posts with the stats line', async () => {
    const DB = fakeD1();
    DB.sqlite.prepare(`INSERT INTO board_scores (board, kind, day, member, name, points, score, total, ms, pins)
      VALUES ('world', 'pin100', 221, 'a000000000000001', 'x', 812, 0, 1000, 1, '')`).run();
    const { calls, fetchImpl } = fakeBsky();
    await postDaily({ ...ENV, DB }, NOW, fetchImpl);
    expect(JSON.parse(calls[3].init.body).record.text).toContain("Yesterday's top score was 812/1,000.");
  });
  it('shows any day on request', async () => {
    expect(await (await handleSocial(new Request('https://x/api/social?day=230'))).text()).toMatch(/📍 Daily #230 starts with /);
  });
});

describe('/.well-known/atproto-did', () => {
  it('serves the DID once it is set, and 404s before', async () => {
    expect((await handleAtprotoDid({})).status).toBe(404);
    expect(await handleAtprotoDid({ BSKY_DID: 'did:plc:abc ' }).text()).toBe('did:plc:abc');
  });
});

describe('routing', () => {
  it('keeps the rendered maps private: tomorrow\'s shows today\'s ten', async () => {
    const { default: worker } = await import('./index.js');
    const env = { ASSETS: { fetch: async () => new Response('png') } };
    expect((await worker.fetch(new Request('https://globalrecall.app/social/223.png'), env)).status).toBe(404);
  });
});
