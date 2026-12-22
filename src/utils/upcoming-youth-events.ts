import type { CalendarEvent } from './calendar';

type Schedule = { eventId?: string; isoDate: string; endDate?: string };

// Dates in the club calendar are inclusive. Fall back to the editorial dates
// only if the calendar could not be loaded during the daily build.
export function upcomingYouthEvents<T extends Schedule>(
  cards: T[],
  calendar?: Pick<CalendarEvent, 'id' | 'date' | 'endDate' | 'source'>[],
  now = new Date(),
) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now);
  const youth = new Map(calendar?.filter(e => e.source.id === 'youth-events').map(e => [e.id, e]));
  return cards.flatMap(card => {
    // Editorial announcements without a calendar ID have their own confirmed dates.
    const event = card.eventId ? youth.get(card.eventId) : undefined;
    if (card.eventId && calendar && !event) return [];
    const isoDate = event?.date ?? card.isoDate;
    const endDate = event?.endDate ?? card.endDate ?? isoDate;
    if (endDate < today) return [];
    const format = (date: string) => date.split('-').reverse().join('.');
    const date = isoDate === endDate ? format(isoDate) : `${format(isoDate)} – ${format(endDate)}`;
    const short = (day: string) => format(day).slice(0, 6);
    const start = isoDate.slice(0, 7) === endDate.slice(0, 7) ? short(isoDate).slice(0, 3) : short(isoDate);
    const shortDate = isoDate === endDate ? short(isoDate) : `${start}–${short(endDate)}`;
    return [{ ...card, isoDate, endDate, date, shortDate }];
  }).sort((a, b) => a.isoDate.localeCompare(b.isoDate) || a.endDate.localeCompare(b.endDate));
}
