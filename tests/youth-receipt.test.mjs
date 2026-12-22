import assert from 'node:assert/strict';
import test from 'node:test';
import { buildYouthReceipt, shouldSendYouthReceipt } from '../supabase/functions/contact-request/youth-receipt.mjs';
import { eventSponsors } from './fixtures/event-sponsors.mjs';

const email = 'family@example.invalid';
const recipients = ['coach@example.invalid', 'assistant@example.invalid'];

test('only explicit youth contacts and youth team inquiries qualify for a receipt', () => {
  for (const topic of ['goalkeeping', 'youth', 'youth-leadership', 'youth-parents', 'youth-finance',
    'team--jugend--u11-e3--trial', 'team--jugend--juniorinnen--u17--general']) {
    assert.equal(shouldSendYouthReceipt({ topic, email, recipients }), true, topic);
  }
  for (const topic of ['general', 'person-coach', 'passwesen', 'youth-other', 'torwarttage-2027', 'event-bambini',
    'team--jugend--u11-e3--friendly', 'team--jugend--trial', 'team--fussball--frauen--trial', 'team--fussball--herren--general']) {
    assert.equal(shouldSendYouthReceipt({ topic, email, recipients }), false, topic);
  }
  for (const address of ['ASSISTANT@example.invalid', 'test@BSVNORDSTERN.DE', 'a,b@example.invalid', 'mail@example.invalid\nBcc: other@example.invalid']) {
    assert.equal(shouldSendYouthReceipt({ topic: 'goalkeeping', email: address, recipients }), false);
  }
});

test('receipt keeps the BSV layout and places one promotion directly after the youth sponsors', () => {
  const promotions = { html: '<tr><td>Sommercamp</td></tr>', text: '\n\nSommercamp' };
  const mail = buildYouthReceipt({ topic: 'team--jugend--u11-e3--trial', email, sponsors: eventSponsors, promotions });
  assert.deepEqual(Object.keys(mail).sort(), ['html', 'subject', 'text', 'to']);
  assert.equal(mail.to, email);
  assert.match(mail.html, /data-bsv-email-standard="1"/);
  assert.match(mail.html, /Jugendsponsor 3.*?<\/td><\/tr><tr><td>Sommercamp<\/td><\/tr>.*?data-bsv-email-footer/s);
  for (const body of [mail.html, mail.text]) {
    assert.match(body, /Anfrage zum Probetraining ist bei uns eingegangen/);
    assert.match(body, /Bitte warte auf die Rückmeldung des Trainerteams/);
    assert.doesNotMatch(body, /zugesagt|reserviert|bestätigt|@example.invalid/i);
    assert.equal(body.match(/Sommercamp/g)?.length, 1);
    assert.ok(body.indexOf('Jugendsponsor 3') < body.indexOf('Sommercamp'));
  }
});

test('a plain youth contact has no trial instructions and keeps both links without an event feed', () => {
  const mail = buildYouthReceipt({ topic: 'youth-parents', email });
  assert.match(mail.subject, /Jugendabteilung/);
  assert.match(mail.text, /Nordstern Post.*Förderverein/s);
  assert.match(mail.text, /bei uns eingegangen/);
  assert.doesNotMatch(mail.text + mail.html, /Probetraining|Trainerteam|undefined/);
});
