import {SUITE_EVENTS_URL,suiteCalendarEvents} from './suite-events.mjs';
import { load } from 'cheerio';

import { CALENDAR_SOURCES } from './calendar-sources.mjs';
export { CALENDAR_SOURCES, CLUB_CALENDAR_URL, YOUTH_EVENTS_CALENDAR_URL, MATCHDAYS_CALENDAR_URL, SUPPORTERS_CALENDAR_URL } from './calendar-sources.mjs';
export type CalendarSource = (typeof CALENDAR_SOURCES)[number];

export type CalendarEvent = {
  id: string;
  title: string;
  description: string;
  location: string;
  start: Date;
  end: Date;
  allDay: boolean;
  googleUrl: string;
  source: CalendarSource;
  date?: string;
  endDate?: string;
  registrationUrl?: string;
  registrationRequired?: boolean | null;
  feeText?: string;
  eventType?: string;
  imageUrl?: string;
  imageAlt?: string;
};

import { escapeHtml } from './calendar-html.mjs';
export { sanitizeCalendarHtml } from './calendar-html.mjs';

type RawEvent = Record<string, string>;

const unescapeText = (value = '') => value
  .replace(/\\n/gi, '\n')
  .replace(/\\,/g, ',')
  .replace(/\\;/g, ';')
  .replace(/\\\\/g, '\\')
  .trim();

const parseIcalDate = (value: string) => {
  const normalized = value.trim();
  const allDay = /^\d{8}$/.test(normalized);
  const match = normalized.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!match) return null;
  const [, year, month, day, hour = '00', minute = '00', second = '00'] = match;
  return {
    allDay,
    date: new Date(Date.UTC(+year, +month - 1, +day, +hour, +minute, +second)),
  };
};

const localTimeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Europe/Berlin',
});

const isLocalMidnight = (date: Date) => localTimeFormat.format(date) === '00:00:00';

const googleDate = (date: Date, allDay: boolean) => allDay
  ? date.toISOString().slice(0, 10).replaceAll('-', '')
  : date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

const createGoogleUrl = (event: Omit<CalendarEvent, 'googleUrl'>) => {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${googleDate(event.start, event.allDay)}/${googleDate(event.end, event.allDay)}`,
  });
  if (event.description) params.set('details', event.description);
  if (event.location) params.set('location', event.location);
  return `https://calendar.google.com/calendar/render?${params}`;
};

const matchdayDescription = (description: string) => {
  // Google appends conference details to the ICS description, even when the
  // description in Calendar already ends after the planned duration.
  const text = load(description.replace(/<\/p\s*>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n'), null, false).text();
  const summary = text.match(/^[\s\S]*?Geplante Dauer:\s*\d+\s*Stunden?\./)?.[0];
  if (!summary) return description;
  return summary.trim().split(/\n\s*\n/)
    .map((paragraph) => `<p>${escapeHtml(paragraph.replace(/\s+/g, ' ').trim())}</p>`)
    .join('');
};

export const parseCalendar = (ics: string, source: CalendarSource = CALENDAR_SOURCES[0]): CalendarEvent[] => {
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const rawEvents: RawEvent[] = [];
  let current: RawEvent | null = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { current = {}; continue; }
    if (line === 'END:VEVENT') {
      if (current) rawEvents.push(current);
      current = null;
      continue;
    }
    if (!current) continue;
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const name = line.slice(0, separator).split(';', 1)[0];
    if (!(name in current)) current[name] = line.slice(separator + 1);
  }

  return rawEvents.flatMap((raw) => {
    const parsedStart = parseIcalDate(raw.DTSTART ?? '');
    if (!parsedStart || !raw.SUMMARY || raw.STATUS === 'CANCELLED') return [];
    const parsedEnd = parseIcalDate(raw.DTEND ?? '') ?? {
      allDay: parsedStart.allDay,
      date: new Date(parsedStart.date.getTime() + (parsedStart.allDay ? 86_400_000 : 3_600_000)),
    };
    const base = {
      id: `${source.id}:${raw.UID ?? `${raw.DTSTART}-${raw.SUMMARY}`}`,
      title: unescapeText(raw.SUMMARY),
      description: source.id === 'spieltage'
        ? matchdayDescription(unescapeText(raw.DESCRIPTION))
        : unescapeText(raw.DESCRIPTION),
      location: unescapeText(raw.LOCATION),
      start: parsedStart.date,
      end: parsedEnd.date,
      allDay: parsedStart.allDay,
      source,
    };
    const googleUrl = createGoogleUrl(base);
    const allDay = parsedStart.allDay || (
      parsedEnd.date > parsedStart.date
      && isLocalMidnight(parsedStart.date)
      && isLocalMidnight(parsedEnd.date)
    );
    return [{ ...base, allDay, googleUrl }];
  }).sort((a, b) => a.start.getTime() - b.start.getTime());
};

export const loadLegacyClubCalendar = async () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const sourceResults = await Promise.all(CALENDAR_SOURCES.map(async (source) => {
    try {
      const response = await fetch(source.url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`Kalender antwortete mit HTTP ${response.status}`);
      const events = parseCalendar(await response.text(), source).filter((event) => event.end >= today);
      return { source, available: true, events };
    } catch (error) {
      console.warn(`Google-Kalender „${source.label}“ konnte nicht geladen werden:`, error);
      return { source, available: false, events: [] as CalendarEvent[] };
    }
  }));

  const events = sourceResults
    .flatMap((result) => result.events)
    .sort((left, right) => left.start.getTime() - right.start.getTime());

  return {
    available: sourceResults.some((result) => result.available),
    complete: sourceResults.every((result) => result.available),
    events,
    sources: sourceResults.map(({ source, available, events: sourceEvents }) => ({
      ...source,
      available,
      eventCount: sourceEvents.length,
    })),
  };
};

export const loadClubCalendar = async () => {
  try {
    const response=await fetch(SUITE_EVENTS_URL,{signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error('Vereinstermine nicht erreichbar.');
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const events=suiteCalendarEvents(await response.json(),CALENDAR_SOURCES).filter(event=>event.endDate>=today);
    return {available:true,complete:true,events,sources:CALENDAR_SOURCES.map(source=>({...source,available:true,eventCount:events.filter(event=>event.source.id===source.id).length}))};
  }catch(error){
    console.warn('Club-Suite-Termine konnten nicht geladen werden:',error);
    return {available:false,complete:false,events:[] as CalendarEvent[],sources:CALENDAR_SOURCES.map(source=>({...source,available:false,eventCount:0}))};
  }
};

let cachedClubCalendar: ReturnType<typeof loadClubCalendar> | undefined;

export const loadClubCalendarCached = () => {
  cachedClubCalendar ??= loadClubCalendar();
  return cachedClubCalendar;
};
