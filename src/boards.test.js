import { describe, it, expect, beforeEach } from 'vitest';
import {
  WORLD, makeCode, cleanCode, makeMember, isMember, cleanName, cleanBoardName,
  worldInitials, handleFor, boardRowName, nameIsClean, worldNameOk, cleanCountry, flagEmoji, validateRename, HANDLE_ADJ, HANDLE_NOUN, cleanKind, rankScore, dailyIdPoints, ordinal, validateSubmit,
  cleanPins, pinsVisible, pinTally, weekStats, landPreview,
} from './boards.js';

describe('board codes', () => {
  it('makes 6-char codes that round-trip through cleanCode', () => {
    for (let i = 0; i < 50; i++) {
      const c = makeCode();
      expect(c).toHaveLength(6);
      expect(cleanCode(c)).toBe(c);
    }
  });
  it('accepts what people paste', () => {
    expect(cleanCode(' abc-def ')).toBe('ABCDEF');
    expect(cleanCode('https://globalrecall.app/play?join=k7m2pq')).toBe('K7M2PQ');
    expect(cleanCode('world')).toBe(WORLD);
  });
  it('rejects ambiguous characters and wrong lengths', () => {
    expect(cleanCode('ABCDE0')).toBeNull();   // 0
    expect(cleanCode('ABCDEI')).toBeNull();   // I
    expect(cleanCode('ABCDE')).toBeNull();
    expect(cleanCode('')).toBeNull();
  });
});

describe('member tokens', () => {
  it('are 16 chars, start with a letter, and validate', () => {
    for (let i = 0; i < 50; i++) {
      const m = makeMember();
      expect(isMember(m)).toBe(true);
      expect(m).toMatch(/^[a-z]/);
    }
  });
  it('rejects junk', () => {
    expect(isMember('1234567890123456')).toBe(false);
    expect(isMember('short')).toBe(false);
    expect(isMember(null)).toBe(false);
  });
});

describe('names', () => {
  it('strips markup and control chars and caps length', () => {
    expect(cleanName('  <b>Dad</b>  ')).toBe('bDad/b');
    expect(cleanName('a\u0000b\nc')).toBe('abc');
    expect(cleanName('x'.repeat(40))).toHaveLength(14);
    expect(cleanBoardName('Cheung   family')).toBe('Cheung family');
  });
  it('world board shows initials only', () => {
    expect(worldInitials('Milo C')).toBe('MIL');
    expect(worldInitials('🙂')).toBe('???');
    expect(worldInitials('')).toBe('???');
  });
  it('blocks rude names for strangers without catching ordinary ones', () => {
    for (const n of ['Fuck', 'f u c k', 'FUUUCK', 'sh1t', 'B!tch', 'Ass', 'big dick', 'Putain', 'enculé', 'pute', 'n1gga'])
      expect(nameIsClean(n), n).toBe(false);
    for (const n of ['Egger', 'MCA', 'Milo C', 'Dickens', 'Cassie', 'Titus', 'Peacock', 'Spicy', 'Constance',
      'Hancock', 'Niger fan', 'Sussex', 'Anastasia', 'Zoë', 'Jade Quail', 'Pedro'])
      expect(nameIsClean(n), n).toBe(true);
    expect(worldNameOk('🙂')).toBe(false);
    expect(worldNameOk('Zoë 🙂')).toBe(true);
  });
  it('turns a country code into a flag', () => {
    expect(flagEmoji('CA')).toBe('🇨🇦');
    expect(flagEmoji('fr')).toBe('🇫🇷');
    expect(flagEmoji('XX')).toBe('');
    expect(cleanCountry('T1')).toBe('');
    expect(cleanCountry('CAN')).toBe('');
  });
  it('validates a rename', () => {
    const m = makeMember();
    expect(validateRename({ name: ' Egger ', boards: [{ id: 'world', member: m }] }))
      .toEqual({ ok: true, value: { name: 'Egger', boards: [{ id: 'world', member: m }] } });
    expect(validateRename({ name: '', boards: [{ id: 'world', member: m }] }).ok).toBe(false);
    expect(validateRename({ name: 'x', boards: [] }).ok).toBe(false);
    expect(validateRename({ name: 'x', boards: [{ id: 'world', member: m }, { id: 'world', member: m }] }).ok).toBe(false);
  });
  it('gives unnamed players a stable two-word handle', () => {
    const m = makeMember();
    expect(handleFor(m)).toBe(handleFor(m));
    expect(handleFor(m)).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    expect(handleFor('')).toBe('Someone');
    const seen = new Set();
    for (let i = 0; i < 400; i++) seen.add(handleFor(makeMember()));
    expect(seen.size).toBeGreaterThan(200);
    for (const w of [...HANDLE_ADJ, ...HANDLE_NOUN]) expect(w.length).toBeLessThanOrEqual(6);
  });
  it('board rows never read ???', () => {
    const m = 'abcdefghij123456';
    expect(boardRowName('Milo C', m, true)).toBe('Milo C');
    expect(boardRowName('Shithead', m, true)).toBe(handleFor(m));
    expect(boardRowName('Shithead', m, false)).toBe('Shithead');   // friends chose to see each other
    expect(boardRowName('', m, true)).toBe(handleFor(m));
    expect(boardRowName('🙂', m, true)).toBe(handleFor(m));
    expect(boardRowName('Milo C', m, false)).toBe('Milo C');
    expect(boardRowName('', m, false)).toBe(handleFor(m));
  });
});

describe('scoring', () => {
  it('ranks by points, then faster time', () => {
    expect(rankScore(901, 60000)).toBeGreaterThan(rankScore(900, 1000));
    expect(rankScore(900, 1000)).toBeGreaterThan(rankScore(900, 2000));
    expect(Number.isSafeInteger(rankScore(1_000_000, 0))).toBe(true);
  });
  it('daily points: countries first, on-sight count second', () => {
    expect(dailyIdPoints(10, 0)).toBeGreaterThan(dailyIdPoints(9, 9));
    expect(dailyIdPoints(9, 8)).toBeGreaterThan(dailyIdPoints(9, 7));
  });
  it('ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 100, 101, 111].map(ordinal))
      .toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '100th', '101st', '111th']);
  });
  it('kinds are short lowercase tags', () => {
    expect(cleanKind('id10')).toBe('id10');
    expect(cleanKind('pin')).toBe('pin');
    expect(cleanKind('ID10')).toBeNull();
    expect(cleanKind('x')).toBeNull();
  });
});

describe('validateSubmit', () => {
  const base = () => ({
    day: 200, kind: 'id10', points: 907, score: 9, total: 10, ms: 95000, name: 'Dad',
    boards: [{ id: 'world', member: makeMember() }],
  });
  it('accepts a good body', () => {
    const v = validateSubmit(base(), 200);
    expect(v.ok).toBe(true);
    expect(v.value.boards[0].id).toBe(WORLD);
  });
  it('accepts any Daily a local date can be on, plus a day of slack', () => {
    // Server UTC Daily 200: players are on 199..201 by time zone; 198 is a
    // late retry from someone already on 199.
    for (const day of [198, 199, 200, 201]) expect(validateSubmit({ ...base(), day }, 200).ok).toBe(true);
    expect(validateSubmit({ ...base(), day: 202 }, 200).error).toBe('invalid-day');
    expect(validateSubmit({ ...base(), day: 197 }, 200).error).toBe('invalid-day');
  });
  it('rejects bad numbers', () => {
    expect(validateSubmit({ ...base(), points: -1 }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), points: 1.5 }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), score: 11 }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), ms: -5 }, 200).ok).toBe(false);
  });
  it('rejects duplicate or malformed boards', () => {
    const m = makeMember();
    expect(validateSubmit({ ...base(), boards: [] }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), boards: [{ id: 'world', member: m }, { id: 'world', member: m }] }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), boards: [{ id: 'ABCDEF', member: 'nope' }] }, 200).ok).toBe(false);
  });
});

describe('board week', () => {
  it('keeps pins only when they add up to the points', () => {
    expect(cleanPins([100, 56, 0], 156)).toBe('100,56,0');
    expect(cleanPins([100, 56, 0], 157)).toBe('');
    expect(cleanPins([101], 101)).toBe('');
    expect(cleanPins([1.5], 1.5)).toBe('');
    expect(cleanPins(undefined, 0)).toBe('');
    expect(cleanPins([], 0)).toBe('');
    expect(cleanPins(Array(21).fill(0), 0)).toBe('');
  });
  it('validateSubmit passes pins through, cleaned', () => {
    const body = { day: 200, kind: 'pin100', points: 150, score: 150, total: 1000, ms: 1, boards: [{ id: 'world', member: makeMember() }] };
    expect(validateSubmit({ ...body, pins: [100, 50] }, 200).value.pins).toBe('100,50');
    expect(validateSubmit({ ...body, pins: [100, 49] }, 200).value.pins).toBe('');
    expect(validateSubmit(body, 200).value.pins).toBe('');
  });
  it('hides a day\'s pins until you played it or it is over everywhere', () => {
    expect(pinsVisible(200, 200, false)).toBe(false);
    expect(pinsVisible(199, 200, false)).toBe(false);
    expect(pinsVisible(198, 200, false)).toBe(true);
    expect(pinsVisible(201, 200, true)).toBe(true);
  });
  it('tallies pins per question', () => {
    expect(pinTally(['100,0', '50,10', ''])).toEqual({ n: 2, avg: [75, 5], right: [2, 0] });
  });

  const days = [10, 11, 12, 13, 14, 15, 16];
  const P = (name, scores, extra = {}) => ({
    name, ...extra,
    days: Object.fromEntries(scores.map((s, i) => [days[i], s == null ? null : { score: s, total: 1000, ms: 60000 + i }]).filter(([, v]) => v)),
  });
  const week = {
    days,
    players: [
      P('Egan', [600, 700, null, 650, 590, 730, 540], { me: true }),
      P('Milo', [700, 810, 640, 600, null, 770, 690]),
      P('Jess', [520, 600, 570, 610, 630, 600, 650]),
      P('Pat', [300, null, null, 420, 460, null, null]),
    ],
    pins: {
      15: { n: 3, avg: [10, 90, 50, 50, 50, 50, 50, 50, 50, 50], right: [0, 3, 2, 2, 2, 2, 2, 2, 2, 2] },
      16: { n: 1, avg: Array(10).fill(0), right: Array(10).fill(0) },
    },
  };
  it('crowns each day and hands out the awards', () => {
    const s = weekStats(week);
    expect(s.days.map(d => s.players[s.winners[d]].name)).toEqual(['Milo', 'Milo', 'Milo', 'Egan', 'Jess', 'Milo', 'Milo']);
    expect(s.awards.wins).toEqual({ names: ['Milo'], value: 5 });
    expect(s.awards.played).toEqual({ names: ['Jess'], value: 7 });
    expect(s.awards.best).toEqual({ name: 'Milo', score: 810, day: 11 });
    expect(s.awards.rise.names).toEqual(['Pat']);
    expect(s.awards.avg.names).toEqual(['Milo']);
    expect(s.rows.map(r => r.name)).toEqual(['Jess', 'Milo', 'Egan', 'Pat']);
  });
  it('picks the hardest and easiest questions, skipping thin days', () => {
    const s = weekStats(week);
    expect(s.hardest[0]).toEqual({ day: 15, i: 0, avg: 10, right: 0, n: 3 });
    expect(s.hardest.every(q => q.day === 15)).toBe(true);
    expect(s.easiest).toEqual([{ day: 15, i: 1, avg: 90, right: 3, n: 3 }]);
  });
  it('gives no awards to a board of one', () => {
    expect(weekStats({ days, players: [week.players[0]] }).awards).toEqual({});
  });
});

describe('landPreview', () => {
  const e = (name, score, ms = 90000) => ({ name, score, total: 1000, ms });
  const board = [e('MUM', 912), e('EGAN', 812), e('JESS', 705)];
  it('slots you in by score', () => {
    const r = landPreview(board, { score: 744, total: 1000, ms: 80000 }, 3);
    expect(r.map(x => x.name || 'YOU')).toEqual(['MUM', 'EGAN', 'YOU', 'JESS']);
    expect(r[2]).toMatchObject({ me: true, rank: 3 });
    expect(r[3].rank).toBe(4);
  });
  it('breaks a tie on time, like the server', () => {
    const slow = landPreview([e('A', 800, 50000)], { score: 800, total: 1000, ms: 60000 }, 1);
    expect(slow[1].me).toBe(true);
    const fast = landPreview([e('A', 800, 50000)], { score: 800, total: 1000, ms: 40000 }, 1);
    expect(fast[0].me).toBe(true);
  });
  it('works on an empty board', () => {
    expect(landPreview([], { score: 500, total: 1000, ms: 1 }, 0)).toEqual([
      { name: '', score: 500, total: 1000, ms: 1, me: true, rank: 1 },
    ]);
  });
  it('keeps you in view past the cut', () => {
    const many = [1000, 990, 980, 970, 960, 950].map((s, i) => e('P' + i, s));
    const r = landPreview(many, { score: 100, total: 1000, ms: 1 }, 6, 5);
    expect(r).toHaveLength(5);
    expect(r[4]).toMatchObject({ me: true, rank: 7 });
  });
  it("doesn't guess a rank below rows it wasn't sent", () => {
    const r = landPreview([e('A', 900)], { score: 100, total: 1000, ms: 1 }, 40);
    expect(r[1]).toMatchObject({ me: true, rank: null });
  });
});
