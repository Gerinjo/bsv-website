import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { goalkeeperCamp, jakoCamp } from '../src/data/camps.ts';
import { keeperSchedules } from '../src/data/torwarttageSchedule.ts';
import { campNotice, campOptions, campRates, campReceipt, campSelection, makeCampRequest, remainingLabel, savedCampReceipt, waitingLabel } from '../src/utils/torwarttage.ts';
import { upcomingYouthEvents } from '../src/utils/upcoming-youth-events.ts';

const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('both Easter camps remain visible on their shared start date and retire separately', () => {
  const events = [{ id: jakoCamp.eventId, date: jakoCamp.isoDate, endDate: jakoCamp.endDate, source: { id: 'youth-events' } }];
  const lineup = at => upcomingYouthEvents([jakoCamp, goalkeeperCamp], events, new Date(at)).map(camp => camp.id);
  assert.deepEqual(lineup('2027-03-30T12:00Z'), ['torwartcamp', 'jako-fussballcamp']);
  assert.deepEqual(lineup('2027-03-31T22:00Z'), ['jako-fussballcamp']);
  assert.deepEqual(lineup('2027-04-02T22:00Z'), []);
  assert.equal(jakoCamp.hours, '9 bis 16 Uhr');
  assert.equal(goalkeeperCamp.hours, '09:30 bis 17:00 Uhr');
  assert.match(jakoCamp.registration, /^https:\/\/team\.jako\.com\/de-de\/team\/fussballcamp_bsv_nordstern_radolfzell\/extended_coupon_order\/$/);
  assert.match(source('data/homeTournaments.ts'), /href: jakoCamp.href/);
  assert.match(source('pages/erlebnis/jako-fussballcamp.astro'), /href=\{camp.registration\}/);
});

test('the Torwarttage use the same group picture on the homepage, in the event listing and in the six-photo recap', () => {
  const gallery = source('data/torwarttageImages.ts');
  const photos = Array.from(gallery.matchAll(/import (\w+) from '\.\.\/\.\.\/public(\/images\/events\/torwarttage\/2026\/[^']+\.webp)'/g));
  assert.equal(new Set(photos.map(([, , path]) => path)).size, 6);
  assert.equal(photos.find(([, key]) => key === 'gruppe')?.[2], goalkeeperCamp.image);
  for (const [, key, path] of photos) {
    assert.ok(gallery.includes('src: ' + key + ','));
    assert.equal(readFileSync(new URL('../public' + path, import.meta.url)).toString('ascii', 8, 12), 'WEBP');
  }
  assert.match(source('data/homeTournaments.ts'), /src: goalkeeperCamp\.image, alt: goalkeeperCamp\.imageAlt/);
  assert.match(source('data/erlebnis.ts'), /logoSrc: goalkeeperCamp\.image, logoAlt: goalkeeperCamp\.imageAlt, coverPhoto: true/);
  assert.match(source('pages/erlebnis/torwartcamp.astro'), /<EventPhotoGallery [^>]+torwarttageGallery/);
});

test('BASIC and TOP follow their separate morning sessions and the shared family finale', () => {
  const afternoon = ['12:30', '13:30', '14:30', '15:15', '16:30', '17:00'];
  assert.deepEqual(keeperSchedules.basic.map(row => row.time), ['09:30', '09:45', ...afternoon]);
  assert.deepEqual(keeperSchedules.top.map(row => row.time), ['09:30', '10:00', '10:30', ...afternoon]);
  for (const [key, schedule] of Object.entries(keeperSchedules)) {
    assert.match(schedule.at(-2).detail, /Eltern.*Anfeuern/);
    assert.match(schedule.at(-1).title, /Siegerehrung und Verabschiedung/);
    const pdf = readFileSync(new URL(`../public/dokumente/torwarttage-2027-${key}.pdf`, import.meta.url));
    assert.equal(pdf.toString('ascii', 0, 5), '%PDF-');
  }
});

test('both menus use the same year-labelled events and the archived URL redirects', () => {
  for (const path of ['data/navigation.ts', 'components/ErlebnisMegaEnhancer.astro']) {
    assert.match(source(path), /experienceGroups\.map/);
    assert.doesNotMatch(source(path), /Save & Play/i);
  }
  assert.match(source('pages/[...slug].astro'), /events\/torwartcamp'[\s\S]*?Astro\.redirect\(withBase\('\/erlebnis\/torwartcamp\/'/);
  assert.match(source('data/erlebnis.ts'), /menuEvent\(goalkeeperCamp\.id\), menuEvent\(jakoCamp\.id\)/);
});

function form(days) {
  const data = new FormData();
  const values = {
    days, firstName: 'Test', lastName: 'Kontakt', childName: 'Beispiel Kind', birthDate: '6.5.2017',
    shirtSize: '152', shirtName: 'Stern', shirtNumber: '1', phone: '00000000',
    email: 'test@example.invalid', consent: 'on', captchaToken: 'test', captchaAnswer: '7',
  };
  for (const [key,value] of Object.entries(values)) data.set(key, value);
  return data;
}

test('the Torwarttage early rate ends at midnight in Radolfzell for all three choices', () => {
  const cutoff = Date.parse('2026-12-31T23:00:00Z');
  for (const [now, prices, label] of [
    [cutoff - 1, [65, 65, 100], 'Frühbucherpreis'],
    [cutoff, [70, 70, 109], 'regulärer Preis'],
  ]) {
    assert.deepEqual(campOptions.map(option => campRates(now)[option.rate]), prices);
    for (const [i, option] of campOptions.entries()) {
      const data = form(option.key);
      data.set('price', '1');
      const { message } = makeCampRequest(data, now);
      assert.match(message, /^Anmeldung · Nordstern Torwarttage 2027/);
      assert.ok(message.includes(`Teilnahmebeitrag: ${prices[i]} € (${label})`));
      assert.doesNotMatch(message, /Vormerkung|Preis folgt/);
    }
  }
});

test('the BSV form routes each camp choice to the club', () => {
  assert.deepEqual(campOptions.map(item => item.key), ['basic', 'top', 'both']);
  for (const option of campOptions) {
    const data = form(option.key);
    data.set('topic', 'other');
    const request = makeCampRequest(data);
    assert.equal(request.topic, 'torwarttage-2027');
    assert.equal(request.privacyAccepted, true);
    assert.equal(request.childName, 'Beispiel Kind');
    assert.equal(request.birthDate, '2017-05-06');
    assert.match(request.message, /Kind: Beispiel Kind · Geburtsdatum 06.05.2017/);
    assert.equal(request.captchaToken, 'test');
    assert.ok(request.message.includes(option.name));
    assert.ok(request.message.includes(option.date));
  }
  const route = readFileSync(new URL('../supabase/setup/torwarttage-2027.sql', import.meta.url), 'utf8');
  assert.match(route, /torwarttage-2027/);
  assert.match(route, /goalkeeping/);
  assert.match(route, /youth-leadership/);
});

test('a booking needs a valid selection, the parent contact and consent', () => {
  assert.throws(() => makeCampRequest(form('invalid')));
  for (const field of ['consent', 'firstName', 'childName', 'birthDate', 'shirtNumber', 'phone']) {
    const data = form('both');
    data.delete(field);
    assert.throws(() => makeCampRequest(data));
  }
});

test('Torwarttage collect a full valid birthday, including leap days and the Berlin date boundary', () => {
  const page = source('components/TorwarttageForm.astro');
  assert.match(page, /name="birthDate"[^>]+required/);
  assert.doesNotMatch(page, /name="birthYear"/);
  assert.match(source('pages/datenschutz.astro'), /Im Betreff beider E-Mails stehen der Name und das Geburtsdatum des Kindes/);
  const data = form('basic');
  const now = Date.parse('2026-12-31T22:59:59Z');
  for (const value of ['2017', '29.02.2017', '31.04.2017', '31.12.1999', '01.01.2027']) {
    data.set('birthDate', value);
    assert.throws(() => makeCampRequest(data, now), /Geburtsdatum/);
  }
  assert.equal(makeCampRequest(data, now + 1000).birthDate, '2027-01-01');
  data.set('birthDate', '29022016');
  assert.equal(makeCampRequest(data).birthDate, '2016-02-29');
  data.set('childName', 'Mila\r\nBcc: spam@example.invalid');
  assert.throws(() => makeCampRequest(data), /Namen|Nachnamen/);
});

test('the Torwarttage list each sold-out day and display the final allocation after submission', () => {
  const available = { basic: true, top: true };
  const full = { basic: false, top: false };
  assert.equal(campNotice(available), '');
  assert.match(campNotice(full), /Beide Tage sind ausgebucht.*Warteliste/);
  for (const { key } of campOptions) {
    assert.equal(waitingLabel(available, key), '');
    assert.match(waitingLabel(full, key), /Ausgebucht.*Warteliste/);
  }
  for (const day of ['basic', 'top']) {
    const places = { ...available, [day]: false };
    const other = day === 'basic' ? 'top' : 'basic';
    assert.ok(campNotice(places).includes(day.toUpperCase() + ' ist ausgebucht'));
    assert.equal(waitingLabel(places, other), '');
    assert.ok(waitingLabel(places, 'both').includes(day.toUpperCase() + ' Warteliste'));
    const receipt = campReceipt({ [day]: 'waiting', [other]: 'reserved' });
    assert.ok(receipt.includes(day.toUpperCase() + ' ist ausgebucht'));
    assert.ok(receipt.includes(other.toUpperCase() + ' · Ein Platz'));
  }
  assert.doesNotMatch(campReceipt({ top: 'waiting' }), /reserviert|BASIC/);
});

test('the camp shows only bookable places and uses the smaller group for both days', () => {
  const available = { basic: true, top: true };
  for (const remaining of [{ basic: 8, top: 9 }, { basic: 9, top: 8 }]) {
    const places = { ...available, remaining };
    for (const day of ['basic', 'top']) {
      assert.equal(remainingLabel(places, day), `Noch ${remaining[day]} von 10 Plätzen frei`);
    }
    assert.equal(remainingLabel(places, 'both'), 'Noch 8 von 10 Plätzen frei');
  }
  const last = { ...available, remaining: { basic: 10, top: 1 } };
  assert.equal(remainingLabel(last, 'basic'), 'Alle 10 Plätze frei');
  assert.equal(remainingLabel(last, 'both'), 'Nur noch 1 Platz frei');
  const mixed = { basic: true, top: false, remaining: { basic: 4, top: 0 } };
  assert.equal(remainingLabel(mixed, 'basic'), 'Noch 4 von 10 Plätzen frei');
  assert.equal(remainingLabel(mixed, 'top'), '');
  assert.equal(remainingLabel(mixed, 'both'), '');
  assert.match(waitingLabel(mixed, 'both'), /TOP Warteliste/);
  assert.equal(remainingLabel(available, 'basic'), '');
  for (const invalid of [-1, 0, '5', 1.5, 11, null, undefined]) {
    const invalidCounts = { ...available, remaining: { basic: invalid, top: 4 } };
    assert.equal(remainingLabel(invalidCounts, 'basic'), '');
    assert.equal(remainingLabel(invalidCounts, 'both'), '');
  }
});

test('the registration page explains which days are payable without publishing bank details', () => {
  const page = source('pages/erlebnis/torwartcamp.astro');
  assert.match(page, /Für reservierte Tage enthält die Bestätigung.*Teilnahmebeitrag.*Jugendkontos/);
  assert.match(page, /Für Wartelistenplätze ist keine Zahlung nötig/);
  assert.doesNotMatch(page, /gesonderte.*Zahlung|IBAN|DE(?:\s*\d){20}/i);
});

test('the camp receipt points to payment details in the confirmation only for reserved days', () => {
  const result = {
    saved: true, ok: true, mailMode: 'live', keeperAllocations: { basic: 'reserved', top: 'waiting' },
    notificationStatus: 'versendet', confirmationStatus: 'versendet',
  };
  const receipt = savedCampReceipt(result, true);
  assert.equal(receipt.needsContact, false);
  assert.match(receipt.message, /BASIC .*reserviert/);
  assert.match(receipt.message, /TOP .*Warteliste/);
  assert.match(receipt.message, /Anmeldebestätigung per E-Mail geschickt/);
  assert.match(receipt.message, /wenn ein Platz frei wird/);
  assert.match(receipt.message, /Beitrag für die reservierten Tage.*Jugendkontos.*Bestätigungsmail/);
  assert.match(receipt.message, /Für Wartelistenplätze ist keine Zahlung nötig/);
  assert.doesNotMatch(receipt.message, /gesonderte.*Zahlung|IBAN|DE(?:\s*\d){20}/i);
  for (const keeperAllocations of [{ top: 'reserved' }, { basic: 'reserved', top: 'reserved' }]) {
    const reserved = savedCampReceipt({ ...result, keeperAllocations }, true);
    assert.match(reserved.message, /Beitrag.*Jugendkontos.*Bestätigungsmail/);
    assert.doesNotMatch(reserved.message, /Warteliste|frei wird/);
  }
  for (const keeperAllocations of [{ basic: 'waiting' }, { basic: 'waiting', top: 'waiting' }]) {
    const waiting = savedCampReceipt({ ...result, keeperAllocations }, true);
    assert.match(waiting.message, /keine Zahlung nötig.*wenn ein Platz frei wird/);
    assert.doesNotMatch(waiting.message, /Beitrag|Jugendkonto|Bankverbindung|überweisen/i);
  }
  const old = savedCampReceipt({ ok: true, keeperAllocations: { basic: 'reserved' } }, true);
  assert.doesNotMatch(old.message, /E-Mail|Warteliste|frei wird|Beitrag|Jugendkonto|Bestätigungsmail/);
  const simulated = savedCampReceipt({ ...result, mailMode: 'test' }, true);
  assert.match(simulated.message, /Testanmeldung/);
  assert.doesNotMatch(simulated.message, /reserviert|per E-Mail geschickt|Beitrag|Jugendkonto|Bestätigungsmail/);
});

test('saved camp registrations remain final when one or both notifications fail', () => {
  for (const [clubFailed, confirmationFailed] of [[false, true], [true, false], [true, true]]) {
    const receipt = savedCampReceipt({
      saved: true, ok: !clubFailed, mailMode: 'live', keeperAllocations: { basic: 'reserved', top: 'waiting' },
      notificationStatus: clubFailed ? 'fehler' : 'versendet',
      confirmationStatus: confirmationFailed ? 'fehler' : 'versendet',
    }, !clubFailed);
    assert.equal(receipt.needsContact, true);
    assert.match(receipt.message, /TOP .*Warteliste/);
    assert.match(receipt.message, /gespeichert.*nicht erneut/);
    assert.doesNotMatch(receipt.message, /Beitrag|Jugendkonto|Bankverbindung|zahl|überweis/i);
    assert.equal(receipt.message.includes('Organisationsteam'), clubFailed);
    assert.equal(receipt.message.includes('nicht per E-Mail schicken'), confirmationFailed);
    assert.equal(receipt.message.includes('per E-Mail geschickt'), !confirmationFailed);
  }
  assert.equal(savedCampReceipt({ saved: true, ok: false }, false).needsContact, true);
  assert.equal(savedCampReceipt({ saved: false, ok: false }, false), null);
});

test('the optional gift checkbox adds just a boolean and keeps the existing registration message unchanged', () => {
  const page = source('components/TorwarttageForm.astro');
  const checkbox = page.match(/<input [^>]*name="giftVoucher"[^>]*>/)?.[0];
  assert.match(checkbox, /type="checkbox"/);
  assert.doesNotMatch(checkbox, /\brequired\b|\bchecked\b/);
  assert.match(page, /PDF-Link.*Bestätigungsmail.*„Für“ und „Von“/);
  assert.match(page, /voucher.disabled = preview.waiting/);
  assert.match(page, /if \(preview.waiting\) voucher.checked = false/);
  const now = Date.parse('2026-12-22T13:00:00Z');
  for (const { key } of campOptions) {
    const data = form(key);
    const original = makeCampRequest(data, now);
    assert.ok(!Object.hasOwn(original, 'giftVoucher'));
    data.set('giftVoucher', 'on');
    assert.deepEqual(makeCampRequest(data, now), { ...original, giftVoucher: true });
    data.set('giftVoucher', 'false');
    assert.deepEqual(makeCampRequest(data, now), original);
  }
});

test('gift availability distinguishes all waiting, mixed days and an unknown availability', () => {
  for (const { key } of campOptions) {
    assert.equal(campSelection(null, key).waiting, false);
    assert.equal(campSelection({ basic: true, top: true }, key).waiting, false);
    const full = campSelection({ basic: false, top: false }, key);
    assert.equal(full.waiting, true);
    assert.match(full.voucherHint, /Wartelistenplätze.*keinen Gutschein/);
    assert.match(full.submitLabel, /Warteliste/);
  }
  for (const free of ['basic', 'top']) {
    const full = free === 'basic' ? 'top' : 'basic';
    const places = { [free]: true, [full]: false };
    assert.equal(campSelection(places, free).waiting, false);
    assert.equal(campSelection(places, full).waiting, true);
    const mixed = campSelection(places, 'both');
    assert.equal(mixed.waiting, false);
    assert.ok(mixed.voucherHint.includes('nur für ' + free.toUpperCase()));
    assert.match(mixed.voucherHint, /beim Absenden/);
    assert.ok(mixed.description.includes(full.toUpperCase() + ' auf die Warteliste'));
  }
});

test('only a sent confirmation reports the final voucher status and the page never displays a PDF URL', () => {
  const result = {
    ok: true, saved: true, notificationStatus: 'versendet', confirmationStatus: 'versendet',
    keeperAllocations: { basic: 'reserved', top: 'waiting' }, voucherStatus: 'included',
    voucherUrl: 'https://example.invalid/gift.pdf',
  };
  const sent = savedCampReceipt(result, true);
  assert.match(sent.message, /PDF-Link zum Geschenkgutschein.*reservierten Camptage.*Bestätigungsmail/);
  assert.doesNotMatch(sent.message, /https?:|gift\.pdf/);
  const waiting = savedCampReceipt({ ...result, voucherStatus: 'waiting', keeperAllocations: { basic: 'waiting' } }, true);
  assert.match(waiting.message, /Wartelistenplätze.*keinen Geschenkgutschein/);
  assert.doesNotMatch(waiting.message, /PDF-Link/);
  for (const changes of [
    { voucherStatus: undefined }, { confirmationStatus: undefined }, { confirmationStatus: 'fehler' },
    { confirmationStatus: 'fehler', voucherStatus: 'waiting' }, { mailMode: 'test' },
  ]) {
    assert.doesNotMatch(savedCampReceipt({ ...result, ...changes }, true).message, /Gutschein|PDF-Link|https?:/i);
  }
});
