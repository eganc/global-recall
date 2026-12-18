// The calendar reminder's .ics, as a Worker route (/api/remind).
//
//   GET ?freq=daily|weekly&at=HHMM&date=YYYYMMDD&lang=en|fr  -> text/calendar
//
// It has to come from the server: iOS Safari only offers its "Add to
// Calendar" sheet for a text/calendar response it navigated to. A file the
// page builds itself just lands in Files. Stateless: nothing is stored, and
// the event text comes from src/reminder.js.

import { cleanRemind, remindIcs } from '../src/reminder.js';

export function handleRemind(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const q = Object.fromEntries(new URL(request.url).searchParams);
  const r = cleanRemind(q);
  if (!r) return new Response('bad reminder', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(remindIcs(r, new Date()), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      // inline, not attachment: Safari on iOS then shows the calendar sheet
      // rather than offering a download. Desktop browsers download it either way.
      'Content-Disposition': 'inline; filename="global-recall-reminder.ics"',
      'Cache-Control': 'no-store',
    },
  });
}
