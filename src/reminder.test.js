import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import * as R from './reminder.js';
import { handleRemind } from '../worker/reminder.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(join(__dirname, '..', 'play.html'), 'utf8');

const daily = { freq: 'daily', at: '1930', date: '20261219', lang: 'en' };
const weekly = { freq: 'weekly', at: '0800', date: '20261224', lang: 'fr' };

describe('play.html mirror', () => {
  it('is a verbatim copy of src/reminder.js without the exports', () => {
    const src = readFileSync(join(__dirname, 'reminder.js'), 'utf8');
    const body = src.slice(src.indexOf('export const REMIND_MINUTES')).replace(/^export /gm, '').trim();
    const m = HTML.match(/\/\/ ── Mirror of src\/reminder\.js[^\n]*\n([\s\S]*?)\n\/\/ ── end reminder mirror/);
    expect(m).toBeTruthy();
    expect(m[1].trim()).toBe(body);
  });
});

describe('remindFirstDate', () => {
  it('starts a daily reminder tomorrow and a weekly one a week out', () => {
    const now = new Date(2026, 11, 31, 19, 20);
    expect(R.remindFirstDate(now, 'daily')).toBe('20270101');
    expect(R.remindFirstDate(now, 'weekly')).toBe('20270107');
  });
});

describe('cleanRemind', () => {
  it('accepts a good reminder and defaults the language', () => {
    expect(R.cleanRemind({ ...daily, lang: 'xx' })).toEqual({ ...daily, lang: 'en' });
    expect(R.cleanRemind(weekly)).toEqual(weekly);
  });
  it('rejects bad frequencies, times and dates', () => {
    expect(R.cleanRemind(null)).toBe(null);
    expect(R.cleanRemind({ ...daily, freq: 'hourly' })).toBe(null);
    expect(R.cleanRemind({ ...daily, at: '2400' })).toBe(null);
    expect(R.cleanRemind({ ...daily, at: '1931' })).toBe(null);
    expect(R.cleanRemind({ ...daily, at: '930' })).toBe(null);
    expect(R.cleanRemind({ ...daily, date: '20260230' })).toBe(null);
    expect(R.cleanRemind({ ...daily, date: '2026-12-19' })).toBe(null);
  });
});

describe('googleRemindUrl', () => {
  it('repeats, shows as Free and private, and uses the player\'s own time zone', () => {
    const u = new URL(R.googleRemindUrl(daily));
    expect(u.origin + u.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(u.searchParams.get('dates')).toBe('20261219T193000/20261219T193500');
    expect(u.searchParams.get('recur')).toBe('RRULE:FREQ=DAILY');
    expect(u.searchParams.get('crm')).toBe('AVAILABLE');
    expect(u.searchParams.get('icc')).toBe('PRIVATE');
    expect(u.searchParams.get('details')).toContain('https://globalrecall.app/play');
  });
  it('repeats weekly on the first date\'s weekday', () => {
    // 2026-12-24 is a Thursday.
    expect(new URL(R.googleRemindUrl(weekly)).searchParams.get('recur')).toBe('RRULE:FREQ=WEEKLY;BYDAY=TH');
  });
  it('rolls the end past midnight', () => {
    const u = new URL(R.googleRemindUrl({ ...daily, at: '2355' }));
    expect(u.searchParams.get('dates')).toBe('20261219T235500/20261220T000000');
  });
});

describe('remindIcs', () => {
  const ics = R.remindIcs(daily, new Date(Date.UTC(2026, 11, 18, 6, 0, 0)));
  const lines = ics.split('\r\n');
  it('is a free, private, repeating, floating-time event with an alarm', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('DTSTART:20261219T193000');
    expect(lines).toContain('DURATION:PT5M');
    expect(lines).toContain('RRULE:FREQ=DAILY');
    expect(lines).toContain('TRANSP:TRANSPARENT');
    expect(lines).toContain('X-MICROSOFT-CDO-BUSYSTATUS:FREE');
    expect(lines).toContain('CLASS:PRIVATE');
    expect(lines).toContain('TRIGGER:PT0S');
    expect(lines).toContain('URL:https://globalrecall.app/play');
    expect(lines).toContain('DTSTAMP:20261218T060000Z');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('escapes text and folds lines at 75 octets', () => {
    const enc = new TextEncoder();
    for (const l of lines) expect(enc.encode(l).length).toBeLessThanOrEqual(75);
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('DESCRIPTION:Today\'s 10 pins are waiting: https://globalrecall.app/play\\n\\nTo stop');
    const fr = R.remindIcs(weekly, new Date()).replace(/\r\n /g, '');
    expect(fr).toContain('RRULE:FREQ=WEEKLY;BYDAY=TH');
    expect(fr).toContain('SUMMARY:🌍 Défi Global Recall');
  });
});

describe('/api/remind', () => {
  const req = (qs, method = 'GET') => new Request(`https://globalrecall.app/api/remind?${qs}`, { method });
  it('serves the .ics inline as text/calendar', async () => {
    const res = handleRemind(req(R.remindQuery(daily)));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toMatch(/^inline/);
    expect(await res.text()).toContain('RRULE:FREQ=DAILY');
  });
  it('refuses a bad reminder and other methods', () => {
    expect(handleRemind(req('freq=daily&at=1930')).status).toBe(400);
    expect(handleRemind(req(R.remindQuery(daily), 'POST')).status).toBe(405);
  });
});
