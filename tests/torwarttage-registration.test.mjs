import assert from 'node:assert/strict';
import test from 'node:test';
import { buildKeeperRegistration, deliverKeeperRegistration } from '../supabase/functions/contact-request/torwarttage-registration.mjs';
import { prepareClubEmail } from '../supabase/functions/_shared/club-email-delivery.mjs';

const registration = {
  id: 'ad3b7570-acff-4006-abb8-700fb22e69ac',
  allocations: { basic: 'reserved', top: 'reserved' },
  recipients: ['trainer@example.invalid', 'youth@example.invalid'],
  firstName: 'Alex', lastName: '<Familie>', email: 'alex@example.invalid', phone: '0123456789',
  message: [
    'Anmeldung · Nordstern Torwarttage 2027', 'Auswahl: BASIC + TOP · 30. und 31. März 2027',
    'Teilnahmebeitrag: 100 € (Frühbucherpreis)', 'Kind: Musterkind · Jahrgang 2017',
    'Trikot: Größe 128 · Nummer 1 · Aufdruck <img src=x>', 'Vegetarisches Mittagessen: Ja',
    'Bitte ruft uns wegen der Verpflegung an.',
  ].join('\n'),
};

test('Torwarttage receipts are distinct, branded and keep application details inside the club', async () => {
  const { notification, confirmation } = buildKeeperRegistration(registration);
  assert.match(notification.subject, /^Neue Anmeldung \| Nordstern Torwarttage 2027 – BASIC \+ TOP · #AD3B7570$/);
  assert.equal(confirmation.subject, 'Anmeldebestätigung | Nordstern Torwarttage 2027 – BASIC + TOP');
  assert.match(notification.html, /&lt;Familie&gt;/);
  assert.match(notification.html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(notification.html, /<img src=x>/);
  assert.match(notification.text, /Frühbucherpreis[\s\S]*Musterkind[\s\S]*Trikot[\s\S]*Vegetarisches[\s\S]*ruft uns/);
  assert.doesNotMatch(confirmation.html + confirmation.text, /<Familie>|Musterkind|Aufdruck|Vegetarisch|0123456789|@example.invalid/);
  assert.match(confirmation.text, /Zahlungsinformationen/);
  assert.match(confirmation.text, /09:30 bis 17:00 Uhr/);
  for (const mail of [notification, confirmation]) {
    const prepared = await prepareClubEmail(mail);
    assert.match(prepared.html, /data-bsv-email-standard="1"/);
    assert.doesNotMatch(prepared.html, /bsv-email-sponsor-slot/);
    assert.match(mail.text, /Anmeldenummer #AD3B7570/);
  }
});

test('allocation alone determines the Torwarttage subject and receipt, including mixed or waiting days', () => {
  const build = allocations => buildKeeperRegistration({ ...registration, allocations }).confirmation;
  const waiting = build({ basic: 'waiting' });
  assert.match(waiting.subject, /Warteliste.*BASIC/);
  assert.doesNotMatch(waiting.text, /TOP|Platz reserviert|Überweisung/);
  const mixed = build({ basic: 'waiting', top: 'reserved' });
  assert.match(mixed.subject, /BASIC Warteliste, TOP reserviert/);
  assert.match(mixed.text, /BASIC · 30. März 2027 – Warteliste\nTOP · 31. März 2027 – Platz reserviert/);
  assert.throws(() => build({ top: 'unknown' }));
  assert.throws(() => build({}));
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
    const status = await deliverKeeperRegistration({ ...registration, db, mode: 'test', sendEmail });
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
