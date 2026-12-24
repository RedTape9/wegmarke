import { addDays, weekday, type Day } from '@wegmarke/core';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
/** Wiederkehrender Kalendertermin für die Lerntage. Uhrzeit bewusst ohne Zeitzone: gilt dort, wo man gerade ist. */
export function buildIcs(o: { id: string; title: string; note: string; today: Day; weekdays: number[]; time: string; minutes: number; until: Day | null }): string {
  const days = o.weekdays.length ? [...o.weekdays].sort() : [0, 1, 2, 3, 4, 5, 6];
  let first = o.today;
  while (!days.includes(weekday(first))) first = addDays(first, 1);
  const names = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  const line = (l: string) => { const out: string[] = []; for (let r = [...l]; r.length; ) out.push((out.length ? ' ' : '') + r.splice(0, 60).join('')); return out.join('\r\n'); };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Wegmarke//DE', 'BEGIN:VEVENT', `UID:${o.id}@wegmarke`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART:${first.replace(/-/g, '')}T${o.time.replace(':', '')}00`, `DURATION:PT${o.minutes}M`, `RRULE:FREQ=WEEKLY;BYDAY=${days.map(d => names[d]).join(',')}${o.until ? `;UNTIL=${o.until.replace(/-/g, '')}T235959` : ''}`,
    `SUMMARY:${esc(o.title)}`, `DESCRIPTION:${esc(o.note)}`, 'END:VEVENT', 'END:VCALENDAR', ''].map(line).join('\r\n');
}
