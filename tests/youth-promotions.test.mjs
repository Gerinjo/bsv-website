import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';
import { buildYouthPromotions, createYouthEventLoader, youthHighlights } from '../supabase/functions/_shared/youth-promotions.mjs';
import { applyEmailBrand } from '../supabase/functions/_shared/club-email-brand.mjs';
import { createClubEmailPreparer } from '../supabase/functions/_shared/club-email-delivery.mjs';
import { SUITE_BRAND_PALETTES } from '../supabase/functions/_shared/suite-brand.mjs';
import { buildYouthReceipt } from '../supabase/functions/contact-request/youth-receipt.mjs';
import { eventSponsors } from './fixtures/event-sponsors.mjs';

const site = 'https://bsvnordstern.de';
const now = new Date('2026-12-22T11:00:00Z');
const card = (id, isoDate = '2027-03-30', endDate = isoDate) => ({
  id, isoDate, endDate, href: '/erlebnis/' + id, title: 'Camp ' + id, soldOut: false,
  image: site + '/images/email/jugend/' + id + '.jpg',
});
const markup = html => load('<table>' + html + '</table>');

test('choose the next three unique upcoming events and omit this registration, full and invitation-only events', () => {
  const events = [
    card('autumn', '2027-10-25'), card('old', '2026-12-21'), card('torwartcamp'), card('zeller-grundschulturnier'),
    { ...card('girls'), soldOut: true }, card('jako', '2027-03-30', '2027-04-02'), card('urmel', '2027-05-01'),
    { ...card('copy'), href: '/erlebnis/urmel/' }, card('summer', '2027-07-28', '2027-08-01'),
  ];
  const currentEventUrl = site + '/erlebnis/torwartcamp/?campaign=mail#ablauf';
  const { html, text } = buildYouthPromotions({ events, currentEventUrl, now });
  const $ = markup(html);
  assert.deepEqual($('.youth-title').map((_, el) => $(el).text().split('\u00a0')[0]).get(), ['Camp jako', 'Camp urmel', 'Camp summer']);
  assert.deepEqual($('.youth-date').map((_, el) => $(el).text()).get(), ['30. März – 2. April 2027', '1. Mai 2027', '28. Juli – 1. August 2027']);
  for (const link of $('a').toArray()) assert.ok(text.includes($(link).attr('href')));
  assert.doesNotMatch(html + text, /autumn|torwartcamp|girls|zeller-grundschulturnier|Camp old|Camp copy/);
  assert.equal(youthHighlights(events, '/erlebnis/torwartcamp', now).length, 3);
  assert.deepEqual(youthHighlights(events, 'https://', now), []);
});

test('the last calendar day is inclusive in Berlin, with a compact one-event layout', () => {
  const events = [card('letzter', '2027-03-30', '2027-03-31')];
  const before = buildYouthPromotions({ events, now: new Date('2027-03-31T21:59:59Z') });
  assert.match(before.text, /30.–31. März 2027/);
  assert.match(markup(before.html)('.youth-photo').attr('style'), /display:table-cell/);
  assert.equal(youthHighlights(events, '', new Date('2027-03-31T22:00:00Z')).length, 0);
});

test('keep both invitations and the overview without a feed and respect requests already submitted', () => {
  for (const submitted of [true, false]) {
    const { html, text } = buildYouthPromotions({ newsletterRequested: submitted, supporterRequested: submitted });
    const $ = markup(html);
    assert.equal($('.youth-banner').length, 0);
    assert.equal($('.youth-info').length, 2);
    for (const path of ['/erlebnis/', '/newsletter/#newsletter', '/foerderverein/']) {
      assert.equal($('a[href="' + site + path + '"]').length, 1);
      assert.ok(text.includes(site + path));
    }
    assert.equal(text.includes('Newsletter abonnieren'), !submitted);
    assert.equal(text.includes('Zum Förderverein'), submitted);
  }
});

test('only allow local event pages and exact image paths, escape all text, reject malformed dates', () => {
  const events = [
    null, {}, card('bad', '2027-02-29'), card('back', '2027-05-02', '2027-05-01'),
    { ...card('one'), href: '//example.invalid/' }, { ...card('two'), href: '/erlebnis/../' },
    { ...card('three'), image: 'https://example.invalid/x.jpg' }, { ...card('four'), href: 'javascript:abc' },
    { ...card('ok'), title: '<script> & "Camp"', alt: '"><script>test' },
  ];
  const { html } = buildYouthPromotions({ events, now });
  const $ = markup(html);
  assert.equal($('.youth-banner').length, 1);
  assert.equal($('.youth-photo img').attr('alt'), '"><script>test');
  assert.match($('.youth-title').text(), /<script> & "Camp"/);
  assert.doesNotMatch(html, /<script>|javascript:|example\.invalid/);
});

test('share public requests, refresh at 15 minutes and discard the fallback after a day', async () => {
  const events = [card('winter')];
  let time = 0, calls = 0;
  const loader = createYouthEventLoader({
    clock: () => time,
    fetcher: async (url, opts) => {
      calls++;
      assert.equal(url, site + '/jugend-events-mail.json');
      assert.deepEqual(opts.headers, { Accept: 'application/json' });
      assert.equal(opts.redirect, 'error');
      if (calls === 1) return Response.json({ version: 1, events });
      if (calls === 2) throw Error('offline');
      return Response.json({ version: 2, events: [] });
    },
  });
  assert.deepEqual(await Promise.all([loader(), loader()]), [events, events]);
  time = 899999;
  assert.deepEqual(await loader(), events);
  assert.equal(calls, 1);
  time++;
  assert.deepEqual(await loader(), events);
  assert.equal(calls, 2);
  time = 86400000;
  assert.deepEqual(await loader(), []);
  assert.equal(calls, 3);
  assert.deepEqual(await createYouthEventLoader({ fetcher: async () => new Response(null, { status: 404 }) })(), []);
});

test('preparation and Suite palettes keep a single responsive row immediately after the youth sponsors', async () => {
  const promotions = buildYouthPromotions({ events: [card('eins'), card('zwei')], now });
  const original = buildYouthReceipt({ topic: 'youth', email: 'familie@example.invalid', sponsors: eventSponsors, promotions });
  const prepare = createClubEmailPreparer({ loadSponsors: async () => [] });
  const prepared = await prepare(await prepare(original));
  for (const palette of SUITE_BRAND_PALETTES) {
    const styled = applyEmailBrand(prepared, { theme_key: 'winter', color_scheme: palette.colors });
    const $ = load(styled.html);
    assert.equal($('style[data-bsv-youth-styles]').length, 1);
    assert.match($('style').text(), /max-width:620px/);
    assert.equal($('[data-bsv-youth-promotions]').length, 1);
    const sponsors = $('[data-bsv-youth-promotions]').prev().children('td');
    assert.equal(sponsors.find('img').length, 4);
    assert.equal(sponsors.attr('bgcolor'), '#ffffff');
    assert.match(sponsors.attr('style'), /background:#ffffff;/);
    assert.equal($('.youth-banner').length, 2);
    assert.equal($('.youth-banner').first().attr('bgcolor'), palette.colors.panel);
    assert.equal(styled.text, original.text);
  }
});
