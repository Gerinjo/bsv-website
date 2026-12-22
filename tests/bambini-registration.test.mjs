import { buildYouthPromotions } from '../supabase/functions/_shared/youth-promotions.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { BAMBINI_EVENT } from '../supabase/functions/_shared/bambini-event.mjs';
import { GIRLS_CUP_EVENT, calculateGirlsCupFee } from '../supabase/functions/_shared/girls-cup-event.mjs';
import { GIRLS_CUP_ROUTING, GIRLS_CUP_SUCCESS_MESSAGE, prepareGirlsCupRegistration } from '../supabase/functions/contact-request/girls-cup-registration.mjs';
import { URMEL_EVENT } from '../supabase/functions/_shared/urmel-event.mjs';
import { getBambiniRouting, BAMBINI_SUCCESS_MESSAGE, prepareBambiniRegistration } from '../supabase/functions/contact-request/bambini-registration.mjs';
import { buildEventConfirmation, deliverEventConfirmation } from '../supabase/functions/_shared/event-confirmation.mjs';
import { buildYouthReceipt, shouldSendYouthReceipt } from '../supabase/functions/contact-request/youth-receipt.mjs';
import { resolveContactRecipients } from '../supabase/functions/contact-request/recipients.mjs';
import { eventSponsors } from './fixtures/event-sponsors.mjs';
import { applyTeamAllocation } from '../supabase/functions/contact-request/team-allocation.mjs';
import { tournamentPayment, YOUTH_TREASURY } from '../supabase/functions/_shared/tournament-payment.mjs';
import { TOURNAMENT_NOTIFICATION_RECIPIENT, buildTournamentNotification, deliverTournamentNotification } from '../supabase/functions/_shared/tournament-notification.mjs';

const valid = (overrides = {}) => ({
  topic: BAMBINI_EVENT.topic, clubName: 'FC Testverein',
  firstName: 'Mara', lastName: 'Muster', email: 'Trainer@Example.org', phone: '+49 (0) 170-1234567',
  timeSlots: ['15:00', '09:00'], registrationAccepted: true, privacyAccepted: true,
  captchaToken: '11111111-1111-4111-8111-111111111111', captchaAnswer: 7, ...overrides,
});
const request = (body) => new Request('https://example.org/contact-request', {
  method: 'POST', headers: { 'Content-Type': 'application/json', origin: 'https://bsvnordstern.de' }, body: JSON.stringify(body),
});

// Exercise the deployed HTTP entrypoint with in-memory database and email adapters.
// No production secrets, network calls, registrations or messages are needed.
const source = stripTypeScriptTypes(readFileSync(new URL('../supabase/functions/contact-request/index.ts', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, ''));
function harness({ emailFails = false, confirmationFails = false, internalFails = false, captchaExpired = false, insertFails = false, trainerEmails = ['current@example.org','co@example.org'], bridgeFails = false, allocationOverride = null, capacityError = false } = {}) {
  const operations = [], mails = [], challenges = new Map();
  challenges.set(valid().captchaToken, { antwort: 7, expires_at: new Date(Date.now() + (captchaExpired ? -60000 : 60000)).toISOString() });
  const db = {
    rpc: async (name, args) => {
      if (name === 'submit_event_registration') {
        if (capacityError) return { data: null, error: { code: 'P0001', message: 'EVENT_FULL:C-Juniorinnen' } };
        operations.push({ table: 'contact_anfragen', operation: 'insert', values: args.p_contact, teams: args.p_teams });
        if (insertFails) return { data: null, error: { message: 'simulated database failure' } };
        return { data: { id: 'registration-123', allocations: allocationOverride ?? args.p_teams.flatMap(team => Array.from({ length: team.count }, (_, index) => ({ category: team.division, clubName: args.p_club_name, teamNumber: index + 1, position: index + 2, status: 'confirmed' }))) } };
      }
      if (name === 'get_event_team_roster') return { data: [{ key: 'E', label: 'E-Juniorinnen', capacity: 8, waitingCapacity: 2, teams: [{ clubName: 'BSV Nordstern Radolfzell', teamNumber: 1, position: 1, status: 'confirmed', host: true }] }] };
      const { routing_key } = args;
      assert.equal(name, 'prepare_trainer_contact_lookup');
      return { data: { payload: { purpose: 'trainer-contact', routingKey: routing_key, requestedAt: new Date().toISOString() }, signature: 'a'.repeat(64) } };
    },
    from(table) {
      const state = { table, operation: 'select', filters: {} };
      const chain = {
        select() { return chain; },
        insert(values) { state.operation = 'insert'; state.values = values; return chain; },
        update(values) { state.operation = 'update'; state.values = values; return chain; },
        delete() { state.operation = 'delete'; return chain; },
        eq(key, value) { state.filters[key] = value; return chain; },
        single() { return chain; }, maybeSingle() { return chain; },
        then(resolve, reject) {
          operations.push(state);
          let data = null, error = null;
          if (table === 'contact_captcha_challenges') {
            data = challenges.get(state.filters.id) ?? null;
            challenges.delete(state.filters.id);
          } else if (table === 'contact_empfaenger') {
            data = { email: 'organizer@example.org', bezeichnung: 'Organisation' };
          } else if (table === 'contact_anfragen' && state.operation === 'insert') {
            if (insertFails) error = { message: 'simulated database failure' };
            else data = { id: 'registration-123' };
          }
          return Promise.resolve({ data, error }).then(resolve, reject);
        },
      };
      return chain;
    },
  };
  let handle;
  runInNewContext(source, {
    Request, Response, URL, crypto, console: { error() {} }, createClient: () => db,
    Deno: { env: { get: (key) => ({ SUPABASE_URL: 'https://example.org', SUPABASE_SERVICE_ROLE_KEY: 'fake-server-key', ALLOWED_ORIGINS: 'https://bsvnordstern.de' })[key] }, serve: (callback) => { handle = callback; } },
    resolveContactRecipients: (options) => resolveContactRecipients({ ...options, fetcher: async () => {
      if (bridgeFails) throw new Error('simulated bridge outage');
      return Response.json({ ok: true, managed: true, label: 'Trainerteam', emails: trainerEmails });
    } }),
    getEmailRuntimeConfig: () => ({ mode: 'test' }),
    sendEmail: async (mail, options) => {
      mails.push({ mail, options });
      if (emailFails || (confirmationFails && mail.to === 'trainer@example.org') || (internalFails && Array.isArray(mail.to))) throw new Error('simulated email failure');
      return { id: 'mail-123', mode: 'test' };
    },
    buildEventConfirmation, deliverEventConfirmation, applyTeamAllocation,
    buildYouthReceipt, shouldSendYouthReceipt,
    TOURNAMENT_NOTIFICATION_RECIPIENT, buildTournamentNotification, deliverTournamentNotification,
    loadYouthSponsors: async () => eventSponsors,
    loadYouthPromotions: async options => buildYouthPromotions(options),
    tournamentPayment,
    GIRLS_CUP_EVENT, GIRLS_CUP_ROUTING, GIRLS_CUP_SUCCESS_MESSAGE, prepareGirlsCupRegistration,
    BAMBINI_EVENT, URMEL_EVENT, getBambiniRouting, BAMBINI_SUCCESS_MESSAGE, prepareBambiniRegistration,
  });
  return { handle, operations, mails };
}

test('both events accept all seven combinations of preferred times in chronological order', () => {
  for (const event of [BAMBINI_EVENT, URMEL_EVENT]) {
    for (let mask = 1; mask < 8; mask++) {
      const chosen = event.timeSlots.filter((_, i) => mask & (1 << i));
      const result = prepareBambiniRegistration(valid({ timeSlots: [...chosen].reverse() }), event);
      assert.equal(result.error, undefined);
      assert.ok(result.message.includes(`Priorisierte Zeitfenster: ${chosen.map((slot) => `${slot} Uhr`).join(', ')}`));
      assert.ok(result.message.includes(event.date));
      assert.ok(result.message.includes(event.venue));
    }
  }
});

test('missing or invalid trainer details, club, preferences and acknowledgements cause no side effects', async () => {
  const invalid = [
    { clubName: '' }, { clubName: 'x'.repeat(161) }, { clubName: 'Verein\nAndere Zeile' },
    { firstName: '' }, { lastName: '' }, { email: 'invalid-address' }, { phone: '' }, { phone: '0170<script>' },
    ...[undefined, null, [], '09:00', {}, ['09:00', '09:00'], ['09:00', '10:00'], ['09:00', null]].map((timeSlots) => ({ timeSlots })),
    { message: 'x'.repeat(2001) }, { message: {} }, { registrationAccepted: false }, { registrationAccepted: 'true' }, { privacyAccepted: false },
    ...[0, -1, 4, 1.5, '2', null, false, [], {}].map(teamCount => ({ teamCount })),
  ];
  for (const topic of [BAMBINI_EVENT.topic, URMEL_EVENT.topic]) for (const override of invalid) {
    const app = harness();
    const response = await app.handle(request(valid({ topic, ...override })));
    assert.equal(response.status, 422, JSON.stringify(override));
    assert.equal(app.operations.length, 0, 'invalid registrations must not consume captcha or write data');
    assert.equal(app.mails.length, 0);
  }
});

test('Bambini registrations allocate one, two or three teams and calculate the trusted total in both emails', async () => {
  for (const event of [BAMBINI_EVENT, URMEL_EVENT]) for (const teamCount of [1, 2, 3]) {
    const app = harness();
    const response = await app.handle(request(valid({ topic: event.topic, teamCount, totalFee: 0, fee: 0 })));
    assert.equal(response.status, 201);
    const saved = app.operations.find(op => op.operation === 'insert');
    assert.equal(saved.teams[0].division, 'Bambini');
    assert.equal(saved.teams[0].count, teamCount);
    assert.deepEqual(Array.from(saved.values.team_time_slots), ['09:00', '15:00']);
    assert.ok(saved.values.nachricht.includes(`Anzahl Mannschaften: ${teamCount}`));
    const total = `${teamCount * event.teamFee} €`;
    assert.equal(app.mails.length, 2);
    for (const { mail } of app.mails) {
      assert.ok(mail.text.includes(`Anzahl Mannschaften: ${teamCount}`));
      assert.ok(mail.text.includes(`Startgebühren insgesamt: ${total}`));
      assert.ok(mail.html.includes(total));
    }
    assert.ok(app.mails[1].mail.text.includes(`${total} insgesamt`));
    assert.equal(app.mails[0].mail.to[0], TOURNAMENT_NOTIFICATION_RECIPIENT);
  }
});

test('Bambini roster preferences use the validated choices instead of browser-supplied database fields', async () => {
  const app = harness();
  const response = await app.handle(request(valid({ timeSlots: ['15:00', '09:00'], team_time_slots: ['12:00'] })));
  assert.equal(response.status, 201);
  const saved = app.operations.find(op => op.operation === 'insert');
  assert.deepEqual(Array.from(saved.values.team_time_slots), ['09:00', '15:00']);
});

test('older cached Bambini forms without a team count still register one team', async () => {
  const app = harness();
  const response = await app.handle(request(valid()));
  assert.equal(response.status, 201);
  assert.equal(app.operations.find(op => op.operation === 'insert').teams[0].count, 1);
  assert.equal(prepareBambiniRegistration(valid()).teamCount, 1);
});

test('a registration stores all wishes and emails the private organizer with trainer reply-to', async () => {
  const app = harness();
  const response = await app.handle(request(valid({ to: 'attacker@example.org', routingKey: 'someone-else', eventDate: 'wrong date' })));
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.saved, true);
  assert.equal(result.notificationStatus, 'versendet');
  assert.match(result.message, /Anmeldung ist bestätigt/);
  assert.ok(!app.operations.some(op => op.table === 'contact_empfaenger'), 'Tournament delivery must not depend on the general contact address book');
  const saved = app.operations.find((op) => op.operation === 'insert').values;
  assert.equal(saved.thema, BAMBINI_EVENT.topic);
  assert.equal(saved.anfrageart, 'kontakt');
  assert.equal(saved.telefon, '+49 (0) 170-1234567');
  assert.equal(saved.email, 'trainer@example.org');
  assert.match(saved.nachricht, /Verein: FC Testverein/);
  assert.match(saved.nachricht, /09:00 Uhr, 15:00 Uhr/);
  assert.equal(app.mails.length, 2);
  const { mail, options } = app.mails[0];
  assert.deepEqual(mail.to, [TOURNAMENT_NOTIFICATION_RECIPIENT]);
  assert.deepEqual(Array.from(saved.empfaenger_emails), [TOURNAMENT_NOTIFICATION_RECIPIENT]);
  assert.equal(mail.reply_to, 'trainer@example.org');
  assert.match(mail.subject, /Bambini-Anmeldung/);
  assert.match(mail.html, /09:00 Uhr, 15:00 Uhr/);
  assert.match(mail.html, /Mara Muster/);
  assert.match(mail.html, /FC Testverein/);
  assert.doesNotMatch(mail.html, /attacker@example.org|wrong date/);
  assert.equal(options.idempotencyKey, 'bambini-registration/test/registration-123');
});

test('names, clubs and free text are escaped in organizer email HTML', async () => {
  const app = harness();
  const response = await app.handle(request(valid({ firstName: '<b>Mara</b>', clubName: 'FC <Test> & Verein', message: '<img src=x onerror=alert(1)>\nNoch eine Zeile' })));
  assert.equal(response.status, 201);
  assert.match(app.mails[0].mail.html, /&lt;b&gt;Mara&lt;\/b&gt;/);
  assert.match(app.mails[0].mail.html, /FC &lt;Test&gt; &amp; Verein/);
  assert.match(app.mails[0].mail.html, /&lt;img src=x onerror=alert\(1\)&gt;<br>Noch eine Zeile/);
  assert.doesNotMatch(app.mails[0].mail.html, /<img\s+src=x|<b>Mara/);
  const confirmation = app.mails[1].mail;
  assert.equal(confirmation.to, 'trainer@example.org');
  assert.match(confirmation.html, /&lt;b&gt;Mara&lt;\/b&gt;/);
  assert.match(confirmation.html, /FC &lt;Test&gt; &amp; Verein/);
  assert.doesNotMatch(confirmation.html, /<img\s+src=x|<b>Mara/);
});

test('every contact-based event sends a separate styled receipt to the applicant', async () => {
  for (const event of [BAMBINI_EVENT, URMEL_EVENT, GIRLS_CUP_EVENT]) {
    const app = harness();
    const response = await app.handle(request(event === GIRLS_CUP_EVENT ? girlsValid() : valid({ topic: event.topic })));
    const result = await response.json();
    assert.equal(response.status, 201);
    assert.equal(result.confirmationStatus, 'versendet');
    const { mail, options } = app.mails[1];
    assert.equal(mail.to, 'trainer@example.org');
    assert.equal(mail.reply_to, TOURNAMENT_NOTIFICATION_RECIPIENT);
    assert.equal(mail.cc, undefined);
    assert.equal(mail.bcc, undefined);
    assert.ok(mail.html.includes(event.title));
    for (const sponsor of eventSponsors) {
      assert.ok(mail.html.includes(sponsor.logo));
      assert.ok(mail.text.includes(`${sponsor.name}: ${sponsor.website}`));
    }
    assert.ok(mail.text.includes(event.address));
    assert.match(mail.html, /#092f20[\s\S]*#f4d638/);
    assert.match(mail.html, /Jérôme Ernsberger[\s\S]*Jugendleiter/);
    assert.match(mail.html, /https:\/\/bsvnordstern.de\/kontakt\/\?thema=person-jerome-ernsberger/);
    assert.match(mail.text, /Teilnahme ist hiermit bestätigt/);
    assert.match(mail.subject, /Anmeldung ist bestätigt/);
    assert.doesNotMatch(mail.text, /Wir prüfen|Eingang eurer Anmeldung|sendet keine zweite Anmeldung|Startzeiten persönlich/);
    assert.match(mail.text, /bar vor Ort[\s\S]*Jugendkasse überweisen/);
    assert.ok(mail.text.includes(YOUTH_TREASURY.accountHolder));
    assert.ok(mail.text.includes(YOUTH_TREASURY.iban.replace(/(.{4})(?=.)/g, '$1 ')));
    assert.ok(mail.text.includes(YOUTH_TREASURY.bic));
    assert.match(mail.text, /Verwendungszweck: .*FC Testverein.*registration-123/);
    assert.match(mail.text, /Anmeldenummer: registration-123/);
    assert.equal(options.idempotencyKey, 'event-confirmation/test/contact_anfragen/registration-123');
    const saved = app.operations.find(op => op.values?.bestaetigung_status);
    assert.equal(saved.values.bestaetigung_status, 'versendet');
    assert.equal(saved.values.bestaetigung_mail_modus, 'test');
  }
});

test('applicant failure preserves internal success and saved registration without inviting resubmission', async () => {
  const app = harness({ confirmationFails: true });
  const response = await app.handle(request(girlsValid()));
  const result = await response.json();
  assert.equal(response.status, 201);
  assert.equal(result.saved, true);
  assert.equal(result.notificationStatus, 'versendet');
  assert.equal(result.confirmationStatus, 'fehler');
  assert.match(result.message, /nicht erneut/);
  assert.equal(app.operations.find(op => op.values?.benachrichtigung_status).values.benachrichtigung_status, 'versendet');
  assert.equal(app.operations.find(op => op.values?.bestaetigung_status).values.bestaetigung_status, 'fehler');
});

test('applicant still receives receipt when the internal notification fails', async () => {
  const app = harness({ internalFails: true });
  const response = await app.handle(request(girlsValid()));
  const result = await response.json();
  assert.equal(response.status, 503);
  assert.equal(result.saved, true);
  assert.equal(result.notificationStatus, 'fehler');
  assert.equal(result.confirmationStatus, 'versendet');
  assert.equal(app.mails[1].mail.to, 'trainer@example.org');
});

test('incorrect, expired and reused captcha challenges cannot submit a registration', async () => {
  for (const [options, fields] of [[{}, { captchaAnswer: 8 }], [{ captchaExpired: true }, {}], [{}, { captchaToken: 'unknown-token' }]]) {
    const app = harness(options);
    assert.equal((await app.handle(request(valid(fields)))).status, 422);
    assert.equal(app.mails.length, 0);
    assert.equal(app.operations.length, 1);
  }
  const app = harness();
  assert.equal((await app.handle(request(valid()))).status, 201);
  assert.equal((await app.handle(request(valid()))).status, 422);
  assert.equal(app.mails.length, 2);
});

test('saved registrations report an email failure without inviting duplicate submissions', async () => {
  const app = harness({ emailFails: true });
  const response = await app.handle(request(valid()));
  assert.equal(response.status, 503);
  const result = await response.json();
  assert.equal(result.saved, true);
  assert.equal(result.notificationStatus, 'fehler');
  assert.match(result.message, /nicht erneut/);
  assert.equal(app.operations.find((op) => op.values?.benachrichtigung_status === 'fehler').values.benachrichtigung_status, 'fehler');
});

test('database failures do not send email or claim the registration was saved', async () => {
  const app = harness({ insertFails: true });
  const response = await app.handle(request(valid()));
  assert.equal(response.status, 500);
  assert.notEqual((await response.json()).saved, true);
  assert.equal(app.mails.length, 0);
});

test('malformed JSON bodies and honeypot have no database or email effects', async () => {
  const app = harness();
  for (const body of [null, [], 'invalid']) assert.equal((await app.handle(request(body))).status, 400);
  assert.equal((await app.handle(request(valid({ website: 'spam' })))).status, 200);
  assert.equal(app.operations.length, 0);
  assert.equal(app.mails.length, 0);
});

test('existing contact, trial and friendly-match routing still work without event fields', async () => {
  for (const [topic, requestType] of [['verein', 'kontakt'], ['team--jugend--u7-g--trial', 'probetraining'], ['team--jugend--u7-g--friendly', 'freundschaftsspiel']]) {
    const app = harness();
    const response = await app.handle(request(valid({ topic, timeSlots: undefined, registrationAccepted: undefined, phone: '', message: 'Eine normale Anfrage zum Fußball.', opponentTeam: 'Bambini' })));
    assert.equal(response.status, 201);
    const saved = app.operations.find((op) => op.operation === 'insert').values;
    assert.equal(saved.anfrageart, requestType);
    assert.equal(saved.nachricht, 'Eine normale Anfrage zum Fußball.');
    assert.equal(app.mails.length, requestType === 'probetraining' ? 2 : 1);
    assert.doesNotMatch(app.mails[0].mail.subject, /Bambini-Anmeldung/);
    const result = await response.json();
    if (requestType === 'probetraining') {
      assert.equal(result.confirmationStatus, 'versendet');
      assert.deepEqual(app.mails[0].mail.to, ['current@example.org', 'co@example.org']);
      assert.equal(app.mails[0].options.idempotencyKey, 'contact-notification/test/registration-123');
      const { mail, options } = app.mails[1];
      assert.equal(mail.to, 'trainer@example.org');
      assert.equal(options.idempotencyKey, 'event-confirmation/test/contact_anfragen/registration-123');
      assert.match(mail.subject, /Probetraining/);
      assert.match(mail.html, /Jugendsponsor 0.*data-bsv-youth-promotions="1"/s);
      assert.equal(mail.html.match(/data-bsv-youth-promotions="1"/g)?.length, 1);
      assert.match(mail.text, /UNSERE JUGENDSPONSOREN.*Newsletter abonnieren/s);
      assert.doesNotMatch(app.mails[0].mail.html, /data-bsv-youth-promotions/);
      assert.doesNotMatch(JSON.stringify(mail), /current@example|co@example|Mara|Muster|normale Anfrage/);
    } else {
      assert.equal(result.confirmationStatus, undefined);
    }
  }
});

test('URMEL registrations use their own event facts and charity purpose with the private organizer', async () => {
  const app = harness();
  const response = await app.handle(request(valid({
    topic: URMEL_EVENT.topic, timeSlots: ['15:00', '12:00', '09:00'],
    eventDate: BAMBINI_EVENT.date, fee: '0 €', to: 'attacker@example.org',
  })));
  assert.equal(response.status, 201);
  const saved = app.operations.find((op) => op.operation === 'insert').values;
  assert.equal(saved.thema, URMEL_EVENT.topic);
  assert.equal(saved.routing_schluessel, 'person-jerome-ernsberger');
  assert.ok(saved.nachricht.includes(URMEL_EVENT.date));
  assert.ok(saved.nachricht.includes(`Startgebühr: ${URMEL_EVENT.fee} pro Mannschaft`));
  assert.ok(saved.nachricht.includes(URMEL_EVENT.charityNote));
  assert.match(saved.nachricht, /09:00 Uhr, 12:00 Uhr, 15:00 Uhr/);
  const { mail } = app.mails[0];
  assert.deepEqual(mail.to, [TOURNAMENT_NOTIFICATION_RECIPIENT]);
  assert.equal(mail.reply_to, 'trainer@example.org');
  assert.ok(mail.subject.includes(URMEL_EVENT.title));
  assert.match(mail.html, /Neue Mannschaftsanmeldung/);
  assert.ok(mail.html.includes(URMEL_EVENT.title));
  assert.doesNotMatch(mail.html, /Weihnacht|Dezember|Unterseesporthalle|35 €|attacker@example.org|Startgebühr: 0/);
  const christmas = harness();
  await christmas.handle(request(valid()));
  assert.doesNotMatch(christmas.mails[0].mail.html, /URMEL|Tombola|25 €/);
  assert.match(christmas.mails[0].mail.html, /Startgebühr: 35 € pro Mannschaft/);
});

test('unrecognized event topics cannot bypass event validation or send a generic contact email', async () => {
  const app = harness();
  const response = await app.handle(request(valid({ topic: 'event-urmel-forged', message: 'Bitte diese Anmeldung versenden.' })));
  assert.equal(response.status, 422);
  assert.equal(app.operations.length, 0);
  assert.equal(app.mails.length, 0);
});

test('an URMEL mail failure preserves the registration without requesting another submission', async () => {
  const app = harness({ emailFails: true });
  const response = await app.handle(request(valid({ topic: URMEL_EVENT.topic })));
  assert.equal(response.status, 503);
  const result = await response.json();
  assert.equal(result.saved, true);
  assert.match(result.message, /nicht erneut/);
  assert.equal(app.operations.find((op) => op.values?.benachrichtigung_status === 'fehler').values.benachrichtigung_status, 'fehler');
});

const girlsValid = (overrides = {}) => valid({
  topic: GIRLS_CUP_EVENT.topic, timeSlots: undefined,
  days: ['2027-02-20', '2027-02-21'],
  teams: [{ division: 'E', count: 1 }, { division: 'B', count: 1 }],
  ...overrides,
});

test('full categories reject the whole registration without saving or sending mail', async () => {
  const app = harness({ capacityError: true });
  const response = await app.handle(request(girlsValid()));
  const result = await response.json();
  assert.equal(response.status, 409);
  assert.equal(result.saved, false);
  assert.match(result.message, /C-Juniorinnen/);
  assert.equal(app.mails.length, 0);
  assert.ok(!app.operations.some(operation => operation.operation === 'insert'));
});

test('waiting-only entries receive an explicit waiting list email without a payment request or participation promise', async () => {
  const app = harness({ allocationOverride: [{ category: 'E', clubName: 'FC Testverein', teamNumber: 1, position: 9, status: 'waiting' }] });
  const response = await app.handle(request(girlsValid({ days: ['2027-02-20'], teams: [{ division: 'E', count: 1 }] })));
  assert.equal(response.status, 201);
  assert.match((await response.json()).message, /Warteliste/);
  const mail = app.mails[1].mail;
  assert.match(mail.subject, /^Warteliste/);
  assert.match(mail.text, /Teilnahme ist noch nicht bestätigt/);
  assert.match(mail.html, /Teilnahme ist noch nicht bestätigt/);
  assert.match(mail.text, /Warteliste, Platz 1/);
  assert.doesNotMatch(mail.text, /Teilnahme ist hiermit bestätigt|Eure Startgebühr|DE77/);
});

test('Christmas Bambini waiting teams receive numbered waiting places without a participation promise or payment request', async () => {
  const app = harness({ allocationOverride: [
    { category: 'Bambini', clubName: 'FC Testverein', teamNumber: 1, position: 27, status: 'waiting' },
    { category: 'Bambini', clubName: 'FC Testverein', teamNumber: 2, position: 28, status: 'waiting' },
  ] });
  const response = await app.handle(request(valid({ teamCount: 2 })));
  assert.equal(response.status, 201);
  assert.match((await response.json()).message, /2 Teams auf der Warteliste/);
  const mail = app.mails.find(({ mail }) => mail.to === 'trainer@example.org').mail;
  assert.match(mail.subject, /^Warteliste/);
  assert.match(mail.text, /Bambini · FC Testverein 1: Warteliste, Platz 3/);
  assert.match(mail.text, /Bambini · FC Testverein 2: Warteliste, Platz 4/);
  assert.match(mail.text, /Teilnahme ist noch nicht bestätigt/);
  assert.match(mail.text, /Warteliste bitte noch nichts bezahlen/);
  assert.doesNotMatch(mail.text, /Eure Teilnahme ist hiermit bestätigt|IBAN:|Bambini-Juniorinnen/);
  assert.match(app.mails[0].mail.text, /Startgebühren insgesamt: 0 €/);
});

test('Christmas Bambini confirms position 24 and puts position 25 on the waiting list, charging only the confirmed team', async () => {
  const app = harness({ allocationOverride: [
    { category: 'Bambini', clubName: 'FC Testverein', teamNumber: 1, position: 24, status: 'confirmed' },
    { category: 'Bambini', clubName: 'FC Testverein', teamNumber: 2, position: 25, status: 'waiting' },
  ] });
  const response = await app.handle(request(valid({ teamCount: 2 })));
  assert.equal(response.status, 201);
  assert.match((await response.json()).message, /1 Team bestätigt, 1 Team auf der Warteliste/);
  const mail = app.mails.find(({ mail }) => mail.to === 'trainer@example.org').mail;
  assert.match(mail.text, /Bambini · FC Testverein 1: Teilnahme bestätigt/);
  assert.match(mail.text, /Bambini · FC Testverein 2: Warteliste, Platz 1/);
  assert.match(mail.text, /35 € insgesamt/);
  assert.doesNotMatch(mail.text, /70 €/);
  assert.match(mail.text, /Warteliste bitte noch nichts bezahlen/);
});

test('D-Juniorinnen waiting list starts after ten tournament places', async () => {
  const app = harness({ allocationOverride: [
    { category: 'D', clubName: 'FC Testverein', teamNumber: 1, position: 11, status: 'waiting' },
    { category: 'D', clubName: 'FC Testverein', teamNumber: 2, position: 12, status: 'waiting' },
  ] });
  const response = await app.handle(request(girlsValid({ days: ['2027-02-20'], teams: [{ division: 'D', count: 2 }] })));
  assert.equal(response.status, 201);
  const mail = app.mails[1].mail;
  assert.match(mail.text, /D-Juniorinnen · FC Testverein 1: Warteliste, Platz 1/);
  assert.match(mail.text, /D-Juniorinnen · FC Testverein 2: Warteliste, Platz 2/);
  assert.doesNotMatch(mail.text, /Eure Startgebühr|DE77/);
});

test('mixed entries confirm only allocated teams and charge only the confirmed team', async () => {
  const app = harness({ allocationOverride: [
    { category: 'E', clubName: 'FC Testverein', teamNumber: 1, position: 8, status: 'confirmed' },
    { category: 'E', clubName: 'FC Testverein', teamNumber: 2, position: 9, status: 'waiting' },
  ] });
  const response = await app.handle(request(girlsValid({ days: ['2027-02-20'], teams: [{ division: 'E', count: 2 }] })));
  assert.equal(response.status, 201);
  assert.match((await response.json()).message, /1 Team bestätigt, 1 Team auf der Warteliste/);
  const mail = app.mails[1].mail;
  assert.match(mail.subject, /bestätigte Teams und Warteliste/);
  assert.match(mail.text, /40 € insgesamt/);
  assert.doesNotMatch(mail.text, /70 €/);
  assert.match(mail.text, /Warteliste bitte noch nichts bezahlen/);
});

test('public team reads return no applicant details and do not create a captcha', async () => {
  const app = harness();
  const response = await app.handle(new Request(`https://example.org/contact-request?action=teams&event=${GIRLS_CUP_EVENT.topic}`));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.categories[0].teams[0].host, true);
  assert.equal(app.operations.length, 0);
  assert.equal(app.mails.length, 0);
  assert.doesNotMatch(JSON.stringify(result), /email|telefon|vorname|nachname|inquiry_id/);
});

test('Girls Cup fees count all teams across selected days, with the discount after the first team', async () => {
  for (const [count, expected] of [[0, 0], [1, 40], [2, 70], [3, 100], [5, 160]]) {
    assert.equal(calculateGirlsCupFee(count), expected);
  }
  for (const count of [-1, 1.5, NaN, Infinity, '2']) assert.throws(() => calculateGirlsCupFee(count));
  for (const fields of [
    { days: ['2027-02-20'], teams: [{ division: 'E', count: 1 }] },
    { days: ['2027-02-21'], teams: [{ division: 'C', count: 2 }, { division: 'B', count: 1 }] },
    { days: ['2027-02-21', '2027-02-20'], teams: [{ division: 'B', count: 1 }, { division: 'D', count: 2 }] },
  ]) {
    const app = harness();
    const response = await app.handle(request(girlsValid(fields)));
    assert.equal(response.status, 201);
    assert.equal((await response.json()).message, GIRLS_CUP_SUCCESS_MESSAGE);
    const count = fields.teams.reduce((sum, team) => sum + team.count, 0);
    const saved = app.operations.find((op) => op.operation === 'insert').values;
    assert.ok(saved.nachricht.includes(`Teams insgesamt: ${count}`));
    assert.ok(saved.nachricht.includes(`Startgebühren insgesamt: ${calculateGirlsCupFee(count)} €`));
    assert.equal(saved.thema, GIRLS_CUP_EVENT.topic);
    assert.equal(saved.routing_schluessel, 'person-jerome-ernsberger');
    assert.equal(app.mails.length, 2);
  }
});

test('Girls Cup rejects mismatched days, malformed team counts and missing contact/consent before side effects', async () => {
  const invalid = [
    ...[undefined, null, [], {}, ['2027-02-20', '2027-02-20'], ['2027-02-22']].map((days) => ({ days })),
    ...[undefined, null, [], {}, [{ division: 'A', count: 1 }], [{ division: 'E', count: 0 }],
      [{ division: 'E', count: -1 }], [{ division: 'E', count: 1.5 }], [{ division: 'E', count: '1' }],
      [{ division: 'E', count: 100 }], [null], [{ division: 'E', count: 1 }, { division: 'E', count: 2 }],
    ].map((teams) => ({ teams })),
    { days: ['2027-02-20'], teams: [{ division: 'B', count: 1 }] },
    { days: ['2027-02-20'], teams: [{ division: 'E', count: 1 }, { division: 'B', count: 1 }] },
    { teams: [{ division: 'D', count: 1 }] },
    { firstName: '' }, { lastName: '' }, { clubName: '' }, { clubName: 'Bad\nName' }, { email: 'bad' }, { phone: '' },
    { registrationAccepted: false }, { registrationAccepted: 'true' }, { privacyAccepted: false },
    { message: {} }, { message: 'x'.repeat(2001) },
  ];
  for (const fields of invalid) {
    const app = harness();
    const response = await app.handle(request(girlsValid(fields)));
    assert.equal(response.status, 422, JSON.stringify(fields));
    assert.equal(app.operations.length, 0);
    assert.equal(app.mails.length, 0);
  }
});

test('Girls Cup organizer email includes trainer, ordered age groups, both dates and trusted total', async () => {
  const app = harness();
  const response = await app.handle(request(girlsValid({
    days: ['2027-02-21', '2027-02-20'], teams: [{ division: 'B', count: 1 }, { division: 'E', count: 2 }],
    firstName: '<b>Mara</b>', clubName: 'FC <Test> & Verein', message: '<img src=x onerror=alert(1)>',
    totalFee: 1, fee: 1, teamCount: 1, to: 'attacker@example.org', eventDate: '2030-01-01',
  })));
  assert.equal(response.status, 201);
  const { mail, options } = app.mails[0];
  assert.deepEqual(mail.to, [TOURNAMENT_NOTIFICATION_RECIPIENT]);
  assert.equal(mail.reply_to, 'trainer@example.org');
  assert.match(mail.subject, /Girls-Cup-Anmeldung/);
  assert.match(mail.html, /20\.02\.2027[\s\S]*21\.02\.2027/);
  assert.match(mail.html, /E-Juniorinnen: 2 Teams/);
  assert.match(mail.html, /B-Juniorinnen: 1 Team/);
  assert.match(mail.html, /Startgebühren insgesamt: 100 €/);
  assert.match(mail.html, /FC &lt;Test&gt; &amp; Verein/);
  assert.match(mail.html, /&lt;b&gt;Mara&lt;\/b&gt;/);
  assert.match(mail.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(mail.html, /<img\s+src=x|<b>Mara|2030|attacker@example.org|Wunschzeiten|Tombola/);
  assert.equal(options.idempotencyKey, 'girls-cup-registration/test/registration-123');
  const confirmation = app.mails[1].mail;
  assert.match(confirmation.text, /Startgebühren insgesamt: 100 €/);
  assert.match(confirmation.text, /E-Juniorinnen: 2 Teams/);
  assert.match(confirmation.text, /B-Juniorinnen: 1 Team/);
  assert.doesNotMatch(confirmation.html, /2030|attacker@example.org|<img\s+src=x|<b>Mara/);
});

test('Girls Cup preserves saved registrations on email failure and rejects reused captcha', async () => {
  const failed = harness({ emailFails: true });
  const response = await failed.handle(request(girlsValid()));
  assert.equal(response.status, 503);
  const result = await response.json();
  assert.equal(result.saved, true);
  assert.match(result.message, /nicht erneut/);
  const app = harness();
  assert.equal((await app.handle(request(girlsValid()))).status, 201);
  assert.equal((await app.handle(request(girlsValid()))).status, 422);
  assert.equal(app.mails.length, 2);
  const insertFailure = harness({ insertFails: true });
  assert.equal((await insertFailure.handle(request(girlsValid()))).status, 500);
  assert.equal(insertFailure.mails.length, 0);
});

test('a team contact submission sends to current Suite recipients, records them privately and ignores browser recipients', async () => {
  const app = harness({trainerEmails:['New@Example.org','co@example.org','new@example.org']});
  const response = await app.handle(request(valid({topic:'team--jugend--u15-c1--general',message:'Bitte um Informationen zum Training.',to:'attacker@example.org',recipients:['attacker@example.org']})));
  assert.equal(response.status,201);
  assert.deepEqual(app.mails[0].mail.to,['new@example.org','co@example.org']);
  assert.equal(app.mails.length,2);
  assert.equal(app.mails[1].mail.to,'trainer@example.org');
  assert.doesNotMatch(JSON.stringify(app.mails[1].mail),/new@example|co@example|attacker@example|Informationen zum Training/);
  const saved=app.operations.find(op=>op.table==='contact_anfragen'&&op.operation==='insert').values;
  assert.equal(saved.empfaenger_email,'new@example.org');assert.deepEqual(saved.empfaenger_emails,['new@example.org','co@example.org']);
  assert.equal(app.operations.some(op=>op.table==='contact_empfaenger'),false);
  assert.doesNotMatch(JSON.stringify(await response.json()),/new@example|co@example|attacker@example/);
});
test('empty trainer assignments and bridge outages prevent storage and outgoing email', async () => {
  for(const [options,status] of [[{trainerEmails:[]},422],[{bridgeFails:true},503]]){
    const app=harness(options);
    const response=await app.handle(request(valid({topic:'team--jugend--u15-c1--general',message:'Bitte um Informationen zum Training.'})));
    assert.equal(response.status,status);assert.equal(app.mails.length,0);assert.equal(app.operations.some(op=>op.table==='contact_anfragen'),false);assert.equal(app.operations.some(op=>op.table==='contact_empfaenger'),false);
  }
});

test('adult contacts, individual staff and internal addresses only receive the usual notification', async () => {
  for (const [topic, email] of [
    ['team--fussball--herren--trial', 'family@example.org'],
    ['person-test', 'family@example.org'],
    ['goalkeeping', 'test@bsvnordstern.de'],
    ['team--jugend--u11-e3--trial', 'CO@Example.org'],
  ]) {
    const app = harness();
    const response = await app.handle(request(valid({ topic, email, message: 'Wann findet das Training statt?' })));
    assert.equal(response.status, 201);
    assert.equal((await response.json()).confirmationStatus, undefined);
    assert.equal(app.mails.length, 1);
    assert.ok(Array.isArray(app.mails[0].mail.to));
    assert.equal(app.operations.some(op => op.values?.bestaetigung_status), false);
  }
});

test('a saved youth inquiry keeps notification and receipt failures separate and cannot be submitted twice', async () => {
  for (const confirmationFails of [true, false]) {
    const app = harness({ confirmationFails, internalFails: !confirmationFails });
    const data = valid({ topic: 'goalkeeping', message: 'Frage zum Torwarttraining.' });
    const response = await app.handle(request(data));
    const result = await response.json();
    assert.equal(response.status, confirmationFails ? 201 : 503);
    assert.equal(result.saved, true);
    assert.equal(result.notificationStatus, confirmationFails ? 'versendet' : 'fehler');
    assert.equal(result.confirmationStatus, confirmationFails ? 'fehler' : 'versendet');
    assert.match(result.message, /nicht erneut/);
    assert.doesNotMatch(result.message, /Anmeldung|Organisation|später erneut/);
    const updates = app.operations.filter(op => op.operation === 'update').map(op => op.values);
    assert.equal(updates[0].benachrichtigung_status, result.notificationStatus);
    assert.equal(updates[1].bestaetigung_status, result.confirmationStatus);
    assert.equal(updates[1].bestaetigung_mail_modus, 'test');
    assert.equal(updates[1].bestaetigung_resend_id, confirmationFails ? null : 'mail-123');
    assert.equal(Boolean(updates[1].bestaetigung_fehler), confirmationFails);
    assert.equal((await app.handle(request(data))).status, 422);
    assert.equal(app.mails.length, 2);
    assert.match(app.mails[1].mail.subject, /Torwarttraining/);
  }
});
