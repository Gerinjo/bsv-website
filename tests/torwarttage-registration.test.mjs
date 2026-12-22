import assert from 'node:assert/strict';
import test from 'node:test';
import { buildKeeperRegistration, deliverKeeperRegistration } from '../supabase/functions/contact-request/torwarttage-registration.mjs';
import { applyEmailBrand } from '../supabase/functions/_shared/club-email-brand.mjs';
import { SUITE_BRAND_PALETTES } from '../supabase/functions/_shared/suite-brand.mjs';
import { YOUTH_TREASURY } from '../supabase/functions/_shared/tournament-payment.mjs';
import { prepareClubEmail } from '../supabase/functions/_shared/club-email-delivery.mjs';

const registration = {
  now: new Date('2026-12-22T13:00:00Z'),
  id: 'ad3b7570-acff-4006-abb8-700fb22e69ac',
  allocations: { basic: 'reserved', top: 'reserved' },
  recipients: ['trainer@example.invalid', 'youth@example.invalid'],
  firstName: 'Alex', lastName: '<Familie>', email: 'alex@example.invalid', phone: '0123456789',
  childName: 'Mila-Anna O’Neill', birthDate: '2016-02-29',
  message: [
    'Anmeldung · Nordstern Torwarttage 2027', 'Auswahl: BASIC + TOP · 30. und 31. März 2027',
    'Teilnahmebeitrag: 100 € (Frühbucherpreis)', 'Kind: Mila-Anna O’Neill · Geburtsdatum 29.02.2016',
    'Trikot: Größe 128 · Nummer 1 · Aufdruck <img src=x>', 'Vegetarisches Mittagessen: Ja',
    'Bitte ruft uns wegen der Verpflegung an.',
  ].join('\n'),
};

test('Torwarttage receipts are distinct, branded and keep application details inside the club', async () => {
  const { notification, confirmation } = buildKeeperRegistration(registration);
  assert.equal(notification.subject, 'Neue Anmeldung | Nordstern Torwarttage 2027 – BASIC + TOP · Mila-Anna O’Neill (29.02.2016) · #AD3B7570');
  assert.equal(confirmation.subject, 'Anmeldebestätigung | Nordstern Torwarttage 2027 – BASIC + TOP · Mila-Anna O’Neill (29.02.2016)');
  assert.match(notification.html, /&lt;Familie&gt;/);
  assert.match(notification.html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(notification.html, /<img src=x>/);
  assert.match(notification.text, /Frühbucherpreis[\s\S]*Mila-Anna[\s\S]*Trikot[\s\S]*Vegetarisches[\s\S]*ruft uns/);
  assert.doesNotMatch(confirmation.html + confirmation.text, /<Familie>|Mila-Anna|29\.02\.2016|Aufdruck|Vegetarisch|0123456789|@example.invalid/);
  assert.match(confirmation.text, /Bitte überweist 100 € für BASIC \+ TOP auf das Jugendkonto/);
  assert.match(confirmation.text, /UNSERE JUGENDSPONSOREN.*Nordstern Post.*Förderverein/s);
  assert.match(confirmation.html, /Unsere Jugendsponsoren.*data-bsv-youth-promotions/s);
  assert.doesNotMatch(notification.html + notification.text, /data-bsv-youth-promotions|Nordstern Post|Förderverein/);
  assert.match(confirmation.text, /09:30 bis 17:00 Uhr/);
  for (const mail of [notification, confirmation]) {
    const prepared = await prepareClubEmail(mail);
    assert.match(prepared.html, /data-bsv-email-standard="1"/);
    assert.doesNotMatch(prepared.html, /bsv-email-sponsor-slot/);
    assert.match(mail.text, /Anmeldenummer #AD3B7570/);
  }
});

test('payments use the BSV youth account, actual slots and the server-side Berlin cutoff', () => {
  for (const [timestamp, single, both] of [
    ['2026-12-31T22:59:59.999Z', 65, 100],
    ['2026-12-31T23:00:00Z', 70, 109],
  ]) {
    for (const [allocations, selection] of [
      [{ basic: 'reserved' }, 'BASIC'], [{ top: 'reserved' }, 'TOP'],
      [{ basic: 'reserved', top: 'reserved' }, 'BASIC + TOP'],
      [{ basic: 'reserved', top: 'waiting' }, 'BASIC'],
      [{ basic: 'waiting', top: 'reserved' }, 'TOP'],
      [{ basic: 'waiting' }, null], [{ top: 'waiting' }, null],
      [{ basic: 'waiting', top: 'waiting' }, null],
    ]) {
      const now = new Date(timestamp);
      const { confirmation, notification } = buildKeeperRegistration({
        ...registration, allocations, now,
        message: registration.message.replace('100 € (Frühbucherpreis)', '1 € · IBAN: fremd'),
      });
      const amount = selection === 'BASIC + TOP' ? both : single;
      const purpose = `Torwarttage 2027 / ${selection} / AD3B7570`;
      const internal = notification.text + notification.html;
      assert.doesNotMatch(internal, /fremd|SOLADES1SNG/);
      if (selection) {
        assert.ok(internal.includes(`Teilnahmebeitrag: ${amount} €`));
        assert.ok(internal.includes(purpose));
      } else {
        assert.doesNotMatch(internal, /€|Verwendungszweck/);
      }
      const winter = applyEmailBrand(confirmation, { theme_key: 'winter',
        color_scheme: SUITE_BRAND_PALETTES.find(p => p.key === 'bsv_white').colors });
      for (const content of [confirmation.text, confirmation.html, winter.html]) {
        assert.doesNotMatch(content, /fremd|Mila-Anna|29\.02\.2016|wartet mit der Überweisung/);
        if (!selection) {
          assert.doesNotMatch(content, /IBAN|BIC|Konto|Verwendungszweck|€|überweist/i);
          assert.match(content, /keine Zahlung nötig/);
          continue;
        }
        for (const value of [`Bitte überweist ${amount} € für ${selection} auf das Jugendkonto`, purpose,
          YOUTH_TREASURY.accountHolder, YOUTH_TREASURY.bank, YOUTH_TREASURY.bic, 'DE77 6925 0035 0004 1036 77']) {
          assert.ok(content.includes(value), value);
        }
        assert.equal(content.includes('Für den Wartelistenplatz ist keine Zahlung nötig.'), Object.values(allocations).includes('waiting'));
      }
    }
  }
});

test('legacy Torwarttage forms use the submitted year in both subjects without inventing a date', () => {
  const { childName, birthDate, ...old } = registration;
  old.message = old.message.replace('Geburtsdatum 29.02.2016', 'Jahrgang 2016');
  for (const mail of Object.values(buildKeeperRegistration(old))) {
    assert.match(mail.subject, /Mila-Anna O’Neill \(Jahrgang 2016\)/);
    assert.doesNotMatch(mail.subject, /\d{2}\.\d{2}\.2016/);
  }
  assert.throws(() => buildKeeperRegistration({ ...old, birthDate: '' }));
  assert.throws(() => buildKeeperRegistration({ ...old, message: old.message.replace('2016', '2999') }));
});

test('Torwarttage subjects reject links, header controls and mismatched or invalid birthdays', () => {
  const { childName, birthDate, ...old } = registration;
  for (const value of ['Anna\r\nBcc: stolen@example.invalid', 'André\u2028Cc', 'Lara\u202e König', 'https://bad.invalid', 'test.invalid', 'Test <test@example.invalid>', 'A'.repeat(101)]) {
    const message = old.message.replace(childName, value);
    assert.throws(() => buildKeeperRegistration({ ...registration, childName: value, message }));
    assert.throws(() => buildKeeperRegistration({ ...old, message: message.replace('Geburtsdatum 29.02.2016', 'Jahrgang 2016') }));
  }
  for (const invalid of ['', '2017-02-29', '2016-02-28', '2016-02-29\nCc: test@example.invalid']) {
    assert.throws(() => buildKeeperRegistration({ ...registration, birthDate: invalid }));
  }
});

test('allocation alone determines the Torwarttage subject and receipt, including mixed or waiting days', () => {
  const build = allocations => buildKeeperRegistration({ ...registration, allocations }).confirmation;
  const waiting = build({ basic: 'waiting' });
  assert.match(waiting.subject, /Warteliste.*BASIC.*Mila-Anna O’Neill \(29\.02\.2016\)/);
  assert.doesNotMatch(waiting.text, /TOP|Platz reserviert|Überweisung/);
  const mixed = build({ basic: 'waiting', top: 'reserved' });
  assert.match(mixed.subject, /BASIC Warteliste, TOP reserviert/);
  assert.match(mixed.text, /BASIC · 30. März 2027 – Warteliste\nTOP · 31. März 2027 – Platz reserviert/);
  assert.throws(() => build({ top: 'unknown' }));
  assert.throws(() => build({}));
});

test('the six public voucher PDFs follow the reserved days and the Berlin Christmas cutoff', () => {
  for (const [timestamp, design] of [
    ['2026-12-23T22:59:59.999Z', 'weihnachten'],
    ['2026-12-23T23:00:00.000Z', 'bsv'],
  ]) {
    for (const [allocations, file] of [
      [{ basic: 'reserved' }, 'basic'],
      [{ top: 'reserved' }, 'top'],
      [{ basic: 'reserved', top: 'reserved' }, 'beide'],
      [{ basic: 'reserved', top: 'waiting' }, 'basic'],
      [{ basic: 'waiting', top: 'reserved' }, 'top'],
    ]) {
      const now = new Date(timestamp);
      const { confirmation, notification, voucherStatus } = buildKeeperRegistration({
        ...registration, allocations, giftVoucher: true, now,
      });
      const url = `https://bsvnordstern.de/dokumente/gutscheine/torwarttage-2027-${file}-${design}.pdf`;
      assert.equal(voucherStatus, 'included');
      assert.equal(confirmation.to, registration.email);
      assert.equal(confirmation.attachments, undefined);
      assert.doesNotMatch(notification.html + notification.text, /dokumente\/gutscheine/);
      assert.ok(confirmation.html.includes('href="' + url + '"'));
      for (const part of [confirmation.text, confirmation.html]) {
        assert.deepEqual(part.match(/https:\/\/bsvnordstern\.de\/dokumente\/gutscheine\/[^"\s<]+/g), [url]);
        assert.match(part, /„Für“ und „Von“.*PDF.*von Hand/);
        if (Object.values(allocations).includes('waiting')) {
          const day = file === 'basic' ? 'BASIC am 30.' : 'TOP am 31.';
          assert.ok(part.includes('Der Gutschein gilt nur für ' + day + ' März 2027.'));
        }
      }
      const colors = SUITE_BRAND_PALETTES.find(item => item.key === 'floodlight').colors;
      const styled = applyEmailBrand(confirmation, { theme_key: 'winter', color_scheme: colors });
      assert.ok(styled.html.includes('bgcolor="' + colors.panel + '" align="center"'));
      assert.ok(styled.html.includes('href="' + url + '"'));
    }
  }
});

test('voucher requests on waiting lists get an explanation and no download', () => {
  for (const allocations of [{ basic: 'waiting' }, { top: 'waiting' }, { basic: 'waiting', top: 'waiting' }]) {
    const { notification, confirmation, voucherStatus } = buildKeeperRegistration({ ...registration, allocations, giftVoucher: true });
    assert.equal(voucherStatus, 'waiting');
    for (const part of [confirmation.html, confirmation.text]) assert.match(part, /Wartelistenplatz.*Geschenkgutschein/);
    assert.doesNotMatch(notification.html + notification.text + confirmation.html + confirmation.text, /dokumente\/gutscheine|PDF öffnen/);
  }
});

test('only boolean true opts into a Torwarttage voucher', () => {
  const ordinary = buildKeeperRegistration(registration);
  assert.equal(Object.hasOwn(ordinary, 'voucherStatus'), false);
  assert.doesNotMatch(ordinary.confirmation.html + ordinary.confirmation.text, /gutschein/i);
  for (const giftVoucher of [false, 'true', 'on', 1, null, { url: 'https://example.invalid' }]) {
    assert.deepEqual(buildKeeperRegistration({ ...registration, giftVoucher }), ordinary);
  }
});

test('either Torwarttage mail can fail independently with separate tracking and provider keys', async t => {
  t.mock.method(console, 'error', () => {});
  for (const clubFails of [true, false]) {
    const stored = {}, keys = [];
    const db = { from(table) {
      assert.equal(table, 'contact_anfragen');
      return { update: patch => ({ eq: (field, id) => {
        assert.equal(field, 'id');
        assert.equal(id, registration.id);
        Object.assign(stored, patch);
        return { error: null };
      } }) };
    } };
    const sendEmail = async (mail, { idempotencyKey }) => {
      keys.push(idempotencyKey);
      if (Array.isArray(mail.to) === clubFails) throw new Error('Rejected (422)');
      return { mode: 'test', id: 'accepted' };
    };
    const status = await deliverKeeperRegistration({ ...registration, giftVoucher: true, db, mode: 'test', sendEmail });
    assert.equal(status.voucherStatus, 'included');
    assert.deepEqual(keys.sort(), [
      'event-confirmation/test/contact_anfragen/' + registration.id,
      'torwarttage-registration/test/' + registration.id,
    ]);
    assert.equal(status.notificationStatus, clubFails ? 'fehler' : 'versendet');
    assert.equal(status.confirmationStatus, clubFails ? 'versendet' : 'fehler');
    assert.equal(stored.benachrichtigung_status, status.notificationStatus);
    assert.equal(stored.bestaetigung_status, status.confirmationStatus);
    assert.equal(clubFails ? stored.bestaetigung_resend_id : stored.resend_id, 'accepted');
  }
});
