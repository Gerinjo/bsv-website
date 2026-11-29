import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchSuiteCalendar } from '../src/utils/calendar-live.mjs';
import { SUITE_EVENTS_URL } from '../src/utils/suite-events.mjs';
import { sanitizeCalendarHtml } from '../src/utils/calendar-html.mjs';

const event = { id: 'new-event', calendar_group: 'youth-events', event_type: 'tournament', title: 'Neuer Cup', date: '2027-02-20', end_date: '2027-02-21', all_day: true };

test('each refresh requests the public Suite feed without a browser cache and includes new and edited events', async () => {
  const calls = [];
  let title = event.title;
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    return Response.json({ events: [{ ...event, title }] });
  };
  const options = { fetcher, now: new Date('2027-02-20T10:00:00Z') };
  assert.equal((await fetchSuiteCalendar(options))[0].title, 'Neuer Cup');
  title = 'Cup mit geändertem Namen';
  assert.equal((await fetchSuiteCalendar(options))[0].title, title);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.url === SUITE_EVENTS_URL && call.options.cache === 'no-store'));
});

test('expired dates use the Berlin calendar day; a multi-day event stays through its final day', async () => {
  const fetcher = async () => Response.json({ events: [event, { ...event, id: 'past', date: '2027-02-19', end_date: '2027-02-20' }] });
  const result = await fetchSuiteCalendar({ fetcher, now: new Date('2027-02-20T23:30:00Z') });
  assert.deepEqual(result.map(event => event.id), ['new-event']);
});

test('a successful empty feed clears deleted events; outages and malformed feeds remain errors', async () => {
  assert.deepEqual(await fetchSuiteCalendar({ fetcher: async () => Response.json({ events: [] }) }), []);
  await assert.rejects(fetchSuiteCalendar({ fetcher: async () => new Response('', { status: 503 }) }));
  await assert.rejects(fetchSuiteCalendar({ fetcher: async () => Response.json({}) }));
});

test('live event descriptions retain formatting while stripping executable markup and attributes', () => {
  const result = sanitizeCalendarHtml('<p onclick="alert(1)">Hallo <strong>BSV</strong></p><script>alert(1)</script><img src=x onerror=alert(2)>');
  assert.match(result, /<p>Hallo <strong>BSV<\/strong><\/p>/);
  assert.doesNotMatch(result, /<script|<img|<p onclick/);
});
