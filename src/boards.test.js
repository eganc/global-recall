import { describe, it, expect, beforeEach } from 'vitest';
import {
  WORLD, makeCode, cleanCode, makeMember, isMember, cleanName, cleanBoardName,
  worldInitials, cleanKind, rankScore, dailyIdPoints, ordinal, validateSubmit,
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
  it('accepts yesterday, rejects tomorrow and older', () => {
    expect(validateSubmit({ ...base(), day: 199 }, 200).ok).toBe(true);
    expect(validateSubmit({ ...base(), day: 201 }, 200).error).toBe('invalid-day');
    expect(validateSubmit({ ...base(), day: 198 }, 200).error).toBe('invalid-day');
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
