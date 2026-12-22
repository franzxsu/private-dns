// Clock helpers shared by the filter and the app, so both agree on when a schedule is on.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const made = new Map();

function clock(tz) {
  let f = made.get(tz);
  if (!f) {
    const o = { hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' };
    try { f = new Intl.DateTimeFormat('en-US', { ...o, timeZone: tz }); } catch { f = new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }); }
    made.set(tz, f);
  }
  return f;
}

/** Local weekday (0 = Sunday), minutes since midnight and date for a moment in a time zone. */
export function local(ts, tz) {
  const p = {};
  for (const x of clock(tz).formatToParts(ts)) p[x.type] = x.value;
  return { dow: DAYS.indexOf(p.weekday), mins: +p.hour * 60 + +p.minute, date: `${p.year}-${p.month}-${p.day}` };
}

export const toMins = (hhmm) => { const [h, m] = hhmm.split(':'); return +h * 60 + +m; };

/** Is the schedule on right now? A night that crosses midnight belongs to the day it started. */
export function scheduleOn(c, ts, tz) {
  if (!c.on || !c.apps.length || !c.days.length) return false;
  const { dow, mins } = local(ts, tz), from = toMins(c.from), to = toMins(c.to);
  if (from === to) return c.days.includes(dow);
  if (from < to) return c.days.includes(dow) && mins >= from && mins < to;
  return (mins >= from && c.days.includes(dow)) || (mins < to && c.days.includes((dow + 6) % 7));
}
