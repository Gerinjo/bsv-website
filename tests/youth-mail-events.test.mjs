import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { goalkeeperCamp, jakoCamp } from '../src/data/camps.ts';
import { youthMailFeed } from '../src/data/youthMailEvents.ts';
import { GET, getStaticPaths } from '../src/pages/images/email/jugend/[id].jpg.ts';

test('mail cards follow the homepage calendar, keep editorial camps and retire at Berlin midnight', () => {
  const cards = [{ ...jakoCamp, soldOut: true }, goalkeeperCamp];
  const calendar = [{ id: jakoCamp.eventId, date: '2027-04-04', endDate: '2027-04-06', source: { id: 'youth-events' } }];
  const day = new Date('2027-03-31T21:59:59Z');
  const feed = youthMailFeed(cards, calendar, day);
  assert.equal(feed.version, 1);
  assert.deepEqual(feed.events.map(({ title, isoDate, endDate, soldOut }) => [title, isoDate, endDate, soldOut]), [
    ['Torwarttage', '2027-03-30', '2027-03-31', false],
    ['JAKO Fußballcamp', '2027-04-04', '2027-04-06', true],
  ]);
  assert.equal(feed.events[0].href, goalkeeperCamp.href);
  assert.equal(feed.events[1].image, 'https://bsvnordstern.de/images/email/jugend/jako-fussballcamp.jpg');
  assert.match(feed.events[1].alt, /JAKO/);
  assert.deepEqual(youthMailFeed(cards, [], day).events, [feed.events[0]]);
  assert.equal(youthMailFeed(cards, undefined, day).events[1].isoDate, jakoCamp.isoDate);
  assert.deepEqual(youthMailFeed(cards, calendar, new Date('2027-03-31T22:00Z')).events, [feed.events[1]]);
  assert.deepEqual(youthMailFeed(cards, calendar, new Date('2027-04-06T22:00Z')).events, []);
});

test('all seven JPEG routes remain available independent of event dates', async () => {
  const routes = getStaticPaths();
  for (const id of ['bodensee-indoor-girls-cup', 'torwartcamp', 'jako-fussballcamp', 'urmel-cup',
    'zeller-grundschulturnier', 'skechers-fussballschule', 'porsche-maedchencamp']) {
    const route = routes.find(item => item.params.id === id);
    assert.ok(route, id);
    const response = await GET(route);
    assert.equal(response.headers.get('content-type'), 'image/jpeg');
    const { format, width, height } = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    assert.deepEqual([format, width, height], ['jpeg', 520, 260]);
  }
});
