// Calendar reminder: after the Daily a player can add a repeating event to
// their own calendar that links back to the game. Mirrored inline in
// play.html ("Mirror of src/reminder.js"); src/reminder.test.js checks the
// copy. The Worker serves the .ics from /api/remind (worker/reminder.js).
//
// Nothing is stored anywhere: the event lives in the player's calendar, and
// they stop it by deleting it there.
//
// Times are "floating" (no time zone), so 7:30 PM stays 7:30 PM when the
// player travels. That matches the Daily, which follows the local date.
//
// The event shows as Free: TRANSP:TRANSPARENT plus Outlook's own busy-status
// property in the .ics, and crm=AVAILABLE on the Google link. It's also
// private (CLASS:PRIVATE, icc=PRIVATE), so anyone who can see the player's
// calendar, at work say, sees a free slot and not "Global Recall".

export const REMIND_MINUTES = 5;
export const REMIND_URL = 'https://globalrecall.app/play';
export const REMIND_FREQS = ['daily', 'weekly'];
const REM_BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

// What the calendar shows. This is the event's text, not game UI, so it lives
// here rather than in STRINGS: the Worker writes it into the .ics.
export const REMIND_TEXT = {
  en: {
    title: '🌍 Global Recall Daily',
    notes: "Today's 10 pins are waiting: " + REMIND_URL + '\n\nTo stop these reminders, delete this event.',
    alarm: "Today's Global Recall Daily is ready",
  },
  fr: {
    title: '🌍 Défi Global Recall',
    notes: 'Les 10 épingles du jour t’attendent : ' + REMIND_URL + '\n\nPour arrêter ces rappels, supprime cet événement.',
    alarm: 'Le défi Global Recall du jour est prêt',
  },
};

const remPad = (n, w = 2) => String(n).padStart(w, '0');
const remYmd = (dt) => `${dt.getFullYear()}${remPad(dt.getMonth() + 1)}${remPad(dt.getDate())}`;

// The first reminder, as a local YYYYMMDD. The player has just played today,
// so a daily one starts tomorrow and a weekly one a week from today (same
// weekday, which is the one the sheet offers).
export function remindFirstDate(now, freq) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (freq === 'weekly' ? 7 : 1));
  return remYmd(d);
}

// Checks a reminder from a query string or the sheet. Returns
// { freq, at, date, lang } or null.
//   freq: 'daily' | 'weekly'
//   at:   'HHMM', 24-hour, on a 5-minute step
//   date: 'YYYYMMDD', the first occurrence (a real date)
export function cleanRemind(q) {
  if (!q) return null;
  const freq = q.freq, at = String(q.at || ''), date = String(q.date || '');
  if (!REMIND_FREQS.includes(freq)) return null;
  const t = /^([01]\d|2[0-3])([0-5]\d)$/.exec(at);
  if (!t || Number(t[2]) % 5) return null;
  const m = /^(20\d\d)(\d\d)(\d\d)$/.exec(date);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  const lang = q.lang === 'fr' ? 'fr' : 'en';
  return { freq, at, date, lang };
}

export function remindQuery(r) {
  return `freq=${r.freq}&at=${r.at}&date=${r.date}&lang=${r.lang}`;
}

function remRrule(r) {
  if (r.freq === 'daily') return 'FREQ=DAILY';
  const y = +r.date.slice(0, 4), mo = +r.date.slice(4, 6), d = +r.date.slice(6, 8);
  return `FREQ=WEEKLY;BYDAY=${REM_BYDAY[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]}`;
}

// Start and end as floating local times, YYYYMMDDTHHMMSS.
function remSpan(r) {
  const y = +r.date.slice(0, 4), mo = +r.date.slice(4, 6), d = +r.date.slice(6, 8);
  const s = new Date(Date.UTC(y, mo - 1, d, +r.at.slice(0, 2), +r.at.slice(2)));
  const e = new Date(s.getTime() + REMIND_MINUTES * 60000);
  const f = (x) => `${x.getUTCFullYear()}${remPad(x.getUTCMonth() + 1)}${remPad(x.getUTCDate())}T${remPad(x.getUTCHours())}${remPad(x.getUTCMinutes())}00`;
  return [f(s), f(e)];
}

// Google Calendar's "add event" link. No time zone on the dates means the
// player's own; recur, crm (AVAILABLE = Free) and icc (visibility) are all
// honoured.
export function googleRemindUrl(r) {
  const tx = REMIND_TEXT[r.lang];
  const [s, e] = remSpan(r);
  const p = new URLSearchParams({
    action: 'TEMPLATE', text: tx.title, dates: `${s}/${e}`, details: tx.notes,
    recur: `RRULE:${remRrule(r)}`, crm: 'AVAILABLE', icc: 'PRIVATE',
  });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

// RFC 5545 text escaping and 75-octet line folding.
function remIcsText(s) {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function remFold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '', len = 0, limit = 75;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > limit) { out.push(cur); cur = ''; len = 0; limit = 74; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

// The .ics file. stamp is the moment it's made (DTSTAMP, UTC).
export function remindIcs(r, stamp) {
  const tx = REMIND_TEXT[r.lang];
  const [s] = remSpan(r);
  const z = (x) => `${x.getUTCFullYear()}${remPad(x.getUTCMonth() + 1)}${remPad(x.getUTCDate())}T${remPad(x.getUTCHours())}${remPad(x.getUTCMinutes())}${remPad(x.getUTCSeconds())}Z`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Millrace//Global Recall//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:remind-${r.freq}-${r.date}-${r.at}@globalrecall.app`,
    `DTSTAMP:${z(stamp)}`,
    `DTSTART:${s}`,
    `DURATION:PT${REMIND_MINUTES}M`,
    `RRULE:${remRrule(r)}`,
    `SUMMARY:${remIcsText(tx.title)}`,
    `DESCRIPTION:${remIcsText(tx.notes)}`,
    `URL:${REMIND_URL}`,
    'TRANSP:TRANSPARENT',
    'CLASS:PRIVATE',
    'X-MICROSOFT-CDO-BUSYSTATUS:FREE',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${remIcsText(tx.alarm)}`,
    'TRIGGER:PT0S',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(remFold).join('\r\n') + '\r\n';
}
