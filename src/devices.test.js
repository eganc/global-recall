import { describe, it, expect } from 'vitest';
import {
  makeTransferCode, cleanTransferCode, formatTransferCode, packIdentity, cleanBundle,
  adoptIdentity, mergeServerDays, deriveMember, whoIs, TRANSFER_CODE_LEN,
} from './devices.js';
import { isMember, makeMember, handleFor } from './boards.js';

// Daily #215 is local day 20799 on this device.
const NUM = 215, LOCAL = 20799;
const world = makeMember(), fam = makeMember();
const boards = { name: 'Egger', world, list: [{ id: 'FDHWDJ', name: 'The Six of Us', member: fam }], posts: {} };

describe('transfer codes', () => {
  it('are 8 symbols that read back from any spelling or link', () => {
    const c = makeTransferCode();
    expect(c).toHaveLength(TRANSFER_CODE_LEN);
    expect(cleanTransferCode(formatTransferCode(c).toLowerCase())).toBe(c);
    expect(cleanTransferCode(`https://globalrecall.app/play#claim=${formatTransferCode(c)}`)).toBe(c);
    expect(cleanTransferCode('ABCD-23')).toBe(null);
    expect(cleanTransferCode('ABCD-2340')).toBe(null);   // 0 isn't in the alphabet
  });
});

describe('identity bundle', () => {
  const daily = { lastDay: LOCAL - 1, streak: 4, longestStreak: 9, lastScore: 674, lastTotal: 1000 };

  it('packs and cleans round trip, in Daily numbers', () => {
    const b = cleanBundle(JSON.parse(JSON.stringify(packIdentity(boards, daily, NUM, LOCAL))));
    expect(b).toEqual({
      v: 1, name: 'Egger', world,
      boards: [{ id: 'FDHWDJ', name: 'The Six of Us', member: fam }],
      daily: { day: 214, streak: 4, longest: 9, score: 674, total: 1000 },
    });
  });

  it('refuses a bad token, board or Daily', () => {
    const ok = packIdentity(boards, daily, NUM, LOCAL);
    expect(cleanBundle({ ...ok, world: 'x' })).toBe(null);
    expect(cleanBundle({ ...ok, v: 2 })).toBe(null);
    expect(cleanBundle({ ...ok, boards: [{ id: 'world', name: 'W', member: fam }] })).toBe(null);
    expect(cleanBundle({ ...ok, daily: { ...ok.daily, streak: -1 } })).toBe(null);
    expect(cleanBundle(null)).toBe(null);
  });

  it('a device that never played packs no Daily', () => {
    expect(packIdentity(boards, {}, NUM, LOCAL).daily).toBe(null);
  });
});

describe('adopting an identity', () => {
  const bundle = cleanBundle(packIdentity(boards, { lastDay: LOCAL, streak: 3, longestStreak: 5, lastScore: 674, lastTotal: 1000 }, NUM, LOCAL));

  it('takes the World token, name and boards, keeps a board only this device had', () => {
    const mine = { name: '', world: makeMember(), list: [{ id: 'WORKAA', name: 'Work', member: makeMember() }], posts: { x: 1 } };
    const { boards: b } = adoptIdentity(mine, {}, bundle, NUM, LOCAL);
    expect(b.world).toBe(world);
    expect(b.name).toBe('Egger');
    expect(b.list.map(x => x.id)).toEqual(['FDHWDJ', 'WORKAA']);
    expect(b.posts).toEqual({ x: 1 });
  });

  it('takes the newer Daily, and the longer best streak either way', () => {
    expect(adoptIdentity(boards, { lastDay: LOCAL - 30, streak: 1, longestStreak: 12 }, bundle, NUM, LOCAL).daily)
      .toEqual({ lastDay: LOCAL, streak: 3, longestStreak: 12, lastScore: 674, lastTotal: 1000 });
    const newer = { lastDay: LOCAL, streak: 7, longestStreak: 7, lastScore: 900, lastTotal: 1000 };
    expect(adoptIdentity(boards, newer, bundle, NUM, LOCAL).daily).toEqual(newer);
  });
});

describe('Dailies from other devices', () => {
  it('marks today played and carries the streak on', () => {
    const d = { lastDay: LOCAL - 2, streak: 5, longestStreak: 5, lastScore: 1, lastTotal: 1000 };
    const { daily, changed } = mergeServerDays(d, [{ day: 213, score: 500, total: 1000 }, { day: 214, score: 600, total: 1000 }, { day: 215, score: 674, total: 1000 }], NUM, LOCAL);
    expect(changed).toBe(true);
    expect(daily).toEqual({ lastDay: LOCAL, streak: 7, longestStreak: 7, lastScore: 674, lastTotal: 1000 });
  });

  it('restarts the streak after a gap, and ignores what this device already has', () => {
    const d = { lastDay: LOCAL - 3, streak: 5, longestStreak: 8 };
    expect(mergeServerDays(d, [{ day: 215, score: 1, total: 1000 }], NUM, LOCAL).daily.streak).toBe(1);
    expect(mergeServerDays({ lastDay: LOCAL }, [{ day: 215, score: 1, total: 1000 }], NUM, LOCAL).changed).toBe(false);
  });
});

describe('derived member tokens', () => {
  it('are the same on every device with the World token, and differ per board', async () => {
    const a = await deriveMember(world, 'FDHWDJ');
    expect(isMember(a)).toBe(true);
    expect(await deriveMember(world, 'FDHWDJ')).toBe(a);
    expect(await deriveMember(world, 'WORKAA')).not.toBe(a);
    expect(await deriveMember(makeMember(), 'FDHWDJ')).not.toBe(a);
  });
});

describe('play.html mirror', () => {
  it('matches src/devices.js, renamed to the inline board helpers', async () => {
    const { readFileSync } = await import('node:fs');
    const html = readFileSync(new URL('../play.html', import.meta.url), 'utf8');
    const block = html.split('// ── Mirror of src/devices.js')[1].split('// ── end mirror of src/devices.js ──')[0];
    let src = readFileSync(new URL('./devices.js', import.meta.url), 'utf8');
    src = src.slice(src.indexOf('\n', src.indexOf('import {')) + 1).replace(/^export /gm, '');
    for (const [a, b] of [['cleanBoardName', 'boardCleanBoardName'], ['cleanName', 'boardCleanName'], ['cleanCode', 'boardCleanCode'],
      ['isMember', 'boardIsMember'], ['CODE_ALPHABET', 'BOARD_CODE_ALPHABET'], ['WORLD', 'BOARD_WORLD']]) {
      src = src.replace(new RegExp(`(?<![A-Za-z_])${a}(?![A-Za-z_])`, 'g'), b);
    }
    expect(block).toContain(src.trim());
  });
});

describe('whoIs', () => {
  const T0 = 20799;
  it('calls a device fresh only when it knows nothing', () => {
    expect(whoIs({ name: '', world: null, list: [] }, {}, T0).fresh).toBe(true);
    expect(whoIs(undefined, undefined, T0).fresh).toBe(true);
    expect(whoIs({ world }, {}, T0).fresh).toBe(false);
    expect(whoIs({ list: [{ id: 'FDHWDJ', name: 'Six', member: fam }] }, {}, T0).fresh).toBe(false);
    expect(whoIs({}, { lastDay: T0 - 30, streak: 1 }, T0).fresh).toBe(false);
  });
  it('shows the chosen name, else the World animal', () => {
    expect(whoIs(boards, {}, T0)).toMatchObject({ named: true, name: 'Egger' });
    const w = whoIs({ name: '', world, list: [] }, {}, T0);
    expect(w.named).toBe(false);
    expect(w.name).toBe(handleFor(world));
    expect(whoIs({}, { lastDay: T0 }, T0).name).toBe('');
  });
  it('counts a streak only while it is alive', () => {
    expect(whoIs(boards, { lastDay: T0 - 1, streak: 12, longestStreak: 20 }, T0)).toMatchObject({ streak: 12, best: 20, playedToday: false });
    expect(whoIs(boards, { lastDay: T0, streak: 13 }, T0)).toMatchObject({ streak: 13, playedToday: true });
    expect(whoIs(boards, { lastDay: T0 - 2, streak: 12, longestStreak: 20 }, T0)).toMatchObject({ streak: 0, best: 20 });
  });
  it('lists friend boards by id and name', () => {
    expect(whoIs(boards, {}, T0).boards).toEqual([{ id: 'FDHWDJ', name: 'The Six of Us' }]);
  });
});
