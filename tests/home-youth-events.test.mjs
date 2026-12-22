import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { upcomingYouthEvents } from '../src/utils/upcoming-youth-events.ts';

const calendarItem = (id, date, endDate = date) => ({ id, date, endDate, source: { id: 'youth-events' } });
const cards = [
  {eventId: 'camp', isoDate: '2027-03-30', endDate: '2027-04-02'},
  {eventId: 'christmas', isoDate: '2026-12-12'},
  {eventId: 'girls', isoDate: '2027-02-20', endDate: '2027-02-21'},
];

test('the fallback keeps a multi-day event through its last day in Germany', () => {
  const events = upcomingYouthEvents(cards, undefined, new Date('2027-02-21T22:59:59Z'));
  assert.deepEqual(events.map(e => e.eventId), ['girls', 'camp']);
  assert.deepEqual(events.map(e => e.shortDate), ['20.–21.02.', '30.03.–02.04.']);
  assert.deepEqual(upcomingYouthEvents(cards, undefined, new Date('2027-02-21T23:00:00Z')).map(e => e.eventId), ['camp']);
  assert.deepEqual(upcomingYouthEvents(cards, undefined, new Date('2027-04-02T22:00:00Z')), []);
});

test('published youth dates control order, rescheduling and removal', () => {
  const now = new Date('2026-12-22T09:00:00Z');
  const source = [calendarItem('girls', '2027-02-20', '2027-02-21'), calendarItem('camp', '2027-01-21')];
  const result = upcomingYouthEvents(cards, source, now);
  assert.deepEqual(result.map(e => e.eventId), ['camp', 'girls']);
  assert.equal(result[0].date, '21.01.2027');
  assert.deepEqual(upcomingYouthEvents(cards, [], now), []);
  assert.deepEqual(upcomingYouthEvents(cards, [{...source[0], source: {id: 'meetings'}}], now), []);
});

test('the Girls Cup banner accompanies information and waiting lists on both pages', () => {
  const source = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
  assert.match(source('components/GirlsCupBanner.astro'), /Ausgebucht/);
  assert.match(source('components/HomeTournamentCard.astro'), /tournament.soldOut && <GirlsCupBanner/);
  const page = source('pages/erlebnis/bodensee-indoor-girls-cup.astro');
  assert.match(page, /<GirlsCupBanner/);
  assert.match(page, /href="#mannschaften"/);
  assert.match(page, /<GirlsCupRegistrationForm/);
  assert.doesNotMatch(page, /Anmeldung ist geöffnet|Teams anmelden/);
  assert.doesNotMatch(source('data/homeTournaments.ts'), /weihnachts-bambini/);
});
