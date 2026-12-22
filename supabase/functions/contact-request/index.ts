import postgres from 'npm:postgres@3.4.7';
import { withContactDatabase } from './database.mjs';
import { applyTeamAllocation } from './team-allocation.mjs';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getEmailRuntimeConfig, sendEmail } from '../_shared/email-service.ts';
import { buildEventConfirmation, deliverEventConfirmation } from '../_shared/event-confirmation.mjs';
import { loadYouthSponsors } from '../_shared/youth-sponsors.mjs';
import { loadYouthPromotions } from '../_shared/youth-promotions.mjs';
import { tournamentPayment } from '../_shared/tournament-payment.mjs';
import { prepareKeeperParticipant } from './torwarttage-participant.mjs';
import { deliverKeeperRegistration } from './torwarttage-registration.mjs';
import { resolveContactRecipients } from './recipients.mjs';
import { buildYouthReceipt, shouldSendYouthReceipt } from './youth-receipt.mjs';
import { BAMBINI_EVENT } from '../_shared/bambini-event.mjs';
import { GIRLS_CUP_EVENT } from '../_shared/girls-cup-event.mjs';
import { GIRLS_CUP_ROUTING, GIRLS_CUP_SUCCESS_MESSAGE, prepareGirlsCupRegistration } from './girls-cup-registration.mjs';
import { URMEL_EVENT } from '../_shared/urmel-event.mjs';
import { getBambiniRouting, BAMBINI_SUCCESS_MESSAGE, prepareBambiniRegistration } from './bambini-registration.mjs';
import { TOURNAMENT_NOTIFICATION_RECIPIENT, buildTournamentNotification, deliverTournamentNotification } from '../_shared/tournament-notification.mjs';

const keeperTopic = 'torwarttage-2027';
const keeperChoices = new Map([
  ['Auswahl: BASIC · 30. März 2027', 'basic'],
  ['Auswahl: TOP · 31. März 2027', 'top'],
  ['Auswahl: BASIC + TOP · 30. und 31. März 2027', 'both'],
]);

const registrationEvents = [BAMBINI_EVENT, URMEL_EVENT];
const getRegistrationEvent = (topic: string) => registrationEvents.find((event) => event.topic === topic);

const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const corsHeaders = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && allowedOrigins.includes(origin) ? origin : allowedOrigins[0] ?? '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin',
});

const json = (body: Record<string, unknown>, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

const text = (value: unknown, maxLength: number) =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : '';

const escapeHtml = (value: unknown) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const getRouting = (topic: string) => {
  if (topic === GIRLS_CUP_EVENT.topic) return GIRLS_CUP_ROUTING;
  const event = getRegistrationEvent(topic);
  if (event) return getBambiniRouting(event);
  if (topic.startsWith('event-')) return null;
  if (!topic.startsWith('team--')) {
    return { routingKey: topic, requestType: 'kontakt', inquiryLabel: 'Kontaktanfrage' } as const;
  }

  const parts = topic.split('--');
  const type = parts.at(-1);
  if (!type || !['trial', 'friendly', 'general'].includes(type) || parts.length < 4) return null;

  return {
    routingKey: parts.slice(0, -1).join('--'),
    requestType: type === 'trial' ? 'probetraining' : type === 'friendly' ? 'freundschaftsspiel' : 'kontakt',
    inquiryLabel: type === 'trial' ? 'Probetraining' : type === 'friendly' ? 'Freundschaftsspiel' : 'Kontaktanfrage',
  } as const;
};

let nativeConnection;
const getSupabase = () => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return null;

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const databaseUrl = Deno.env.get('SUPABASE_DB_URL');
  return databaseUrl ? withContactDatabase(client, () => nativeConnection ??= postgres(databaseUrl, {
    prepare: false, max: 1, idle_timeout: 5, connect_timeout: 5,
  })) : client;
};

Deno.serve(async (request) => {
  const origin = request.headers.get('origin');

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (origin && allowedOrigins.length && !allowedOrigins.includes(origin)) {
    return json({ ok: false, message: 'Diese Herkunft ist nicht zugelassen.' }, 403, origin);
  }

  const supabase = getSupabase();
  if (!supabase) {
    console.error('Supabase-Konfiguration fehlt.');
    return json({ ok: false, message: 'Das Kontaktformular ist momentan nicht verfügbar.' }, 500, origin);
  }

  if (request.method === 'GET' && new URL(request.url).searchParams.get('action') === keeperTopic) {
    const { data, error } = await supabase.rpc('get_torwarttage_2027_availability', { p_mode: getEmailRuntimeConfig().mode });
    if (error || !data) return json({ ok: false, message: 'Die Platzübersicht ist gerade nicht erreichbar.' }, 503, origin);
    return json({
      ok: true, basic: data.basic, top: data.top,
      remaining: { basic: data.remaining?.basic, top: data.remaining?.top },
    }, 200, origin);
  }

  if (request.method === 'GET' && new URL(request.url).searchParams.get('action') === 'teams') {
    const eventTopic = new URL(request.url).searchParams.get('event') ?? '';
    if (![GIRLS_CUP_EVENT, ...registrationEvents].some(event => event.topic === eventTopic)) return json({ ok: false, message: 'Veranstaltung nicht gefunden.' }, 404, origin);
    const { data, error } = await supabase.rpc('get_event_team_roster', { p_event_topic: eventTopic });
    if (error) return json({ ok: false, message: 'Die Mannschaftsliste ist gerade nicht erreichbar.' }, 503, origin);
    return json({ ok: true, categories: data }, 200, origin);
  }

  if (request.method === 'GET') {
    const a = crypto.getRandomValues(new Uint8Array(1))[0] % 8 + 2;
    const b = crypto.getRandomValues(new Uint8Array(1))[0] % 9 + 1;

    const { data: challenge, error } = await supabase
      .from('contact_captcha_challenges')
      .insert({ antwort: a + b })
      .select('id')
      .single();

    if (error || !challenge?.id) {
      console.error('Captcha konnte nicht erstellt werden:', error);
      return json({ ok: false, message: 'Der Spamschutz konnte nicht geladen werden.' }, 500, origin);
    }

    // Abgelaufene Aufgaben werden nebenbei entfernt; die aktuelle Aufgabe bleibt zehn Minuten gültig.
    const { error: cleanupError } = await supabase
      .from('contact_captcha_challenges')
      .delete()
      .lt('expires_at', new Date().toISOString());
    if (cleanupError) console.error('Abgelaufene Captchas konnten nicht entfernt werden:', cleanupError);

    return json({ ok: true, a, b, token: challenge.id }, 200, origin);
  }

  if (request.method !== 'POST') {
    return json({ ok: false, message: 'Diese Anfrage wird nicht unterstützt.' }, 405, origin);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new Error('invalid_body');
  } catch {
    return json({ ok: false, message: 'Die Formulardaten sind ungültig.' }, 400, origin);
  }

  // Das unsichtbare Feld lässt einfache Bots ohne weitere Verarbeitung ins Leere laufen.
  if (text(body.website, 200)) {
    return json({ ok: true, message: 'Vielen Dank! Deine Nachricht wurde erfolgreich gesendet.' }, 200, origin);
  }

  const topic = text(body.topic, 200);
  const firstName = text(body.firstName, 80);
  const lastName = text(body.lastName, 80);
  const email = text(body.email, 160).toLowerCase();
  const phone = text(body.phone, 40);
  const clubName = text(body.clubName, 160);
  const opponentTeam = text(body.opponentTeam, 100);
  const registrationEvent = getRegistrationEvent(topic);
  const bambini = registrationEvent ? prepareBambiniRegistration(body, registrationEvent) : null;
  if (bambini?.error) return json({ ok: false, message: bambini.error }, 422, origin);
  const girlsRegistration = topic === GIRLS_CUP_EVENT.topic ? prepareGirlsCupRegistration(body) : null;
  if (girlsRegistration?.error) return json({ ok: false, message: girlsRegistration.error }, 422, origin);
  let teamRegistration = bambini ?? girlsRegistration;
  let message = teamRegistration?.message ?? text(body.message, 5000);
  // The published form already sends the selected dates in the second line.
  const keeperDays = topic === keeperTopic ? keeperChoices.get(message.split('\n', 2)[1]?.trim()) : undefined;
  if (topic === keeperTopic && !keeperDays) {
    return json({ ok: false, message: 'Bitte wählt einen oder beide Camptage aus.' }, 422, origin);
  }
  const giftVoucher = Boolean(keeperDays) && body.giftVoucher === true;
  // Freeze both the tariff and the voucher design before any database or sponsor lookup.
  const requestedAt = keeperDays ? new Date() : undefined;
  if (keeperDays) {
    const participant = prepareKeeperParticipant({ childName: body.childName, birthDate: body.birthDate, message });
    if (participant.error) return json({ ok: false, message: participant.error }, 422, origin);
    const voucherNote = 'Geschenkgutschein gewünscht';
    if (message.split('\n').some((line: string) => line.trim() === voucherNote)) {
      return json({ ok: false, message: 'Bitte wählt den Geschenkgutschein im Formular aus.' }, 422, origin);
    }
    if (giftVoucher) {
      message += '\n' + voucherNote;
      if (message.length > 5000) return json({ ok: false, message: 'Die Anmeldedaten sind zu lang.' }, 422, origin);
    }
  }
  const captchaToken = text(body.captchaToken, 80);
  const captchaAnswer = typeof body.captchaAnswer === 'number'
    ? body.captchaAnswer
    : Number.parseInt(text(body.captchaAnswer, 4), 10);
  const privacyAccepted = body.privacyAccepted === true;
  const routing = getRouting(topic);

  if (!routing || firstName.length < 2 || lastName.length < 2 || message.length < 10) {
    return json({ ok: false, message: 'Bitte prüfe deine Eingaben.' }, 422, origin);
  }

  if (routing.requestType === 'freundschaftsspiel' && (clubName.length < 2 || opponentTeam.length < 1)) {
    return json({ ok: false, message: 'Bitte gib den Vereinsnamen und die Mannschaftsbezeichnung an.' }, 422, origin);
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false, message: 'Bitte gib eine gültige E-Mail-Adresse ein.' }, 422, origin);
  }

  if (phone && !/^[0-9+() /-]{6,40}$/.test(phone)) {
    return json({ ok: false, message: 'Bitte gib eine gültige Telefonnummer ein.' }, 422, origin);
  }

  if (!privacyAccepted) {
    return json({ ok: false, message: 'Bitte bestätige die Datenschutzerklärung.' }, 422, origin);
  }

  if (!captchaToken || !Number.isInteger(captchaAnswer)) {
    return json({ ok: false, message: 'Bitte löse den Spamschutz.' }, 422, origin);
  }

  // Löschen und Zurückgeben macht die Aufgabe auch bei parallelen Requests einmalig nutzbar.
  const { data: captcha, error: captchaError } = await supabase
    .from('contact_captcha_challenges')
    .delete()
    .eq('id', captchaToken)
    .select('antwort, expires_at')
    .maybeSingle();

  if (
    captchaError ||
    !captcha ||
    new Date(captcha.expires_at).getTime() < Date.now() ||
    captcha.antwort !== captchaAnswer
  ) {
    return json({ ok: false, message: 'Die Antwort beim Spamschutz ist nicht richtig oder abgelaufen.' }, 422, origin);
  }

  let recipient;
  try { recipient = teamRegistration
    ? { bezeichnung: 'Turnierorganisation · Jérôme Ernsberger', emails: [TOURNAMENT_NOTIFICATION_RECIPIENT] }
    : await resolveContactRecipients({ db: supabase, routingKey: routing.routingKey }); }
  catch { return json({ ok: false, message: 'Die Kontaktzuordnung ist vorübergehend nicht verfügbar. Bitte versuche es später erneut.' }, 503, origin); }
  if (!recipient.emails.length) {
    return json({ ok: false, message: 'Für dieses Anliegen ist momentan keine Kontaktadresse hinterlegt.' }, 422, origin);
  }

  const emailConfig = getEmailRuntimeConfig();
  const contactValues = {
      thema: topic,
      routing_schluessel: routing.routingKey,
      anfrageart: routing.requestType,
      empfaenger_email: recipient.emails[0],
      empfaenger_emails: recipient.emails,
      vorname: firstName,
      nachname: lastName,
      email,
      telefon: phone || null,
      gegner_verein: routing.requestType === 'freundschaftsspiel' ? clubName : null,
      gegner_mannschaft: routing.requestType === 'freundschaftsspiel' ? opponentTeam : null,
      nachricht: message,
      datenschutz_bestaetigt: true,
      ...(bambini ? { team_time_slots: bambini.timeSlots } : {}),
    };
  const { data: inquiry, error: insertError } = teamRegistration
    ? await supabase.rpc('submit_event_registration', {
        p_contact: contactValues, p_club_name: clubName, p_mode: emailConfig.mode,
        p_teams: girlsRegistration ? body.teams : [{ division: 'Bambini', count: bambini.teamCount }],
      })
    : keeperDays
      ? await supabase.rpc('submit_torwarttage_2027', { p_contact: contactValues, p_days: keeperDays, p_mode: emailConfig.mode })
      : await supabase.from('contact_anfragen').insert(contactValues).select('id').single();
  if (insertError?.code === 'P0001' && insertError.message?.startsWith('EVENT_FULL:')) {
    return json({ ok: false, saved: false, message: `Bei den ${insertError.message.slice('EVENT_FULL:'.length)} sind die Turnier- und Wartelistenplätze für die gewählte Teamanzahl bereits belegt. Bitte reduziert die Teamanzahl oder wählt eine andere Altersklasse.` }, 409, origin);
  }

  if (insertError || !inquiry?.id) {
    console.error('Kontaktanfrage konnte nicht gespeichert werden:', insertError);
    return json({ ok: false, message: 'Die Anfrage konnte nicht gespeichert werden.' }, 500, origin);
  }

  const inquiryId = inquiry.id as string;
  if (keeperDays) {
    const keeperAllocations = inquiry.allocations;
    const [sponsors, promotions] = await Promise.all([
      loadYouthSponsors(), loadYouthPromotions({ currentEventUrl: '/erlebnis/torwartcamp/' }),
    ]);
    const { notificationStatus, confirmationStatus, voucherStatus } = await deliverKeeperRegistration({
      db: supabase, mode: emailConfig.mode, sendEmail,
      id: inquiryId, allocations: keeperAllocations, recipients: recipient.emails,
      childName: body.childName, birthDate: body.birthDate,
      firstName, lastName, email, phone, message, sponsors, promotions, giftVoucher, now: requestedAt,
    });
    const ok = notificationStatus === 'versendet';
    return json({
      ok, saved: true, mailMode: emailConfig.mode, notificationStatus, confirmationStatus, inquiryId, keeperAllocations,
      ...(voucherStatus ? { voucherStatus } : {}),
      message: !ok || confirmationStatus === 'fehler'
        ? 'Die Anmeldung ist gespeichert. Beim E-Mail-Versand gab es ein Problem. Bitte sendet die Anmeldung nicht erneut ab.'
        : 'Vielen Dank! Eure Anmeldung zu den Nordstern Torwarttagen ist eingegangen.',
    }, ok ? 201 : 503, origin);
  }

  if (girlsRegistration) teamRegistration = applyTeamAllocation(girlsRegistration, inquiry.allocations);
  else if (bambini && topic === BAMBINI_EVENT.topic) teamRegistration = applyTeamAllocation(bambini, inquiry.allocations, BAMBINI_EVENT);
  const allocatedMessage = teamRegistration?.message ?? message;
  const safeMessage = escapeHtml(allocatedMessage).replaceAll('\n', '<br>');
  const safeFullName = `${escapeHtml(firstName)} ${escapeHtml(lastName)}`;
  const friendlyMatchRows = routing.requestType === 'freundschaftsspiel'
    ? `
            <tr><td><strong>Verein</strong></td><td>${escapeHtml(clubName)}</td></tr>
            <tr><td><strong>Mannschaft</strong></td><td>${escapeHtml(opponentTeam)}</td></tr>`
    : '';

  const youthReceipt = !teamRegistration && shouldSendYouthReceipt({ topic, email, recipients: recipient.emails });
  let notificationStatus = 'versendet';
  if (teamRegistration) {
    notificationStatus = await deliverTournamentNotification({
      db: supabase, table: 'contact_anfragen', id: inquiryId, mode: emailConfig.mode, sendEmail,
      idempotencyKey: `${bambini ? 'bambini-registration' : 'girls-cup-registration'}/${emailConfig.mode}/${inquiryId}`,
      message: buildTournamentNotification({
        event: registrationEvent ?? GIRLS_CUP_EVENT,
        firstName, lastName, email, phone, message: allocatedMessage, reference: inquiryId,
        subject: `BSV Nordstern ${bambini ? 'Bambini-Anmeldung' : 'Girls-Cup-Anmeldung'}: ${routing.inquiryLabel} von ${firstName} ${lastName}`,
        sponsors: await loadYouthSponsors(),
      }),
    });
  } else {
    try {
      const emailResult = await sendEmail({
        to: recipient.emails,
        reply_to: email,
        subject: `BSV Nordstern Kontaktanfrage: ${routing.inquiryLabel} von ${firstName.replace(/[\r\n]/g, ' ')} ${lastName.replace(/[\r\n]/g, ' ')}`,
        html: `
          <div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#222">
            <h2>Neue Anfrage über bsvnordstern.de</h2>
            <table cellpadding="6" cellspacing="0" style="border-collapse:collapse;font-size:14px">
              <tr><td><strong>Anliegen</strong></td><td>${escapeHtml(routing.inquiryLabel)}</td></tr>
              <tr><td><strong>Zuordnung</strong></td><td>${escapeHtml(recipient.bezeichnung)}</td></tr>
              ${friendlyMatchRows}
              <tr><td><strong>Name</strong></td><td>${safeFullName}</td></tr>
              <tr><td><strong>E-Mail</strong></td><td>${escapeHtml(email)}</td></tr>
              <tr><td><strong>Telefon</strong></td><td>${phone ? escapeHtml(phone) : 'nicht angegeben'}</td></tr>
            </table>
            <h3>Nachricht</h3>
            <p>${safeMessage}</p>
          </div>`,
      }, youthReceipt ? { idempotencyKey: `contact-notification/${emailConfig.mode}/${inquiryId}` } : undefined);

      const { error: updateError } = await supabase
        .from('contact_anfragen')
        .update({
          benachrichtigung_status: 'versendet',
          mail_modus: emailResult.mode,
          resend_id: emailResult.id,
          benachrichtigung_fehler: null,
        })
        .eq('id', inquiryId);
      if (updateError) console.error('Kontaktstatus konnte nicht aktualisiert werden:', updateError);
    } catch (error) {
      notificationStatus = 'fehler';
      const detail = error instanceof Error ? error.message.slice(0, 2000) : 'Unbekannter E-Mail-Fehler';
      console.error('Kontakt-E-Mail konnte nicht versendet werden:', error);

      const { error: updateError } = await supabase
        .from('contact_anfragen')
        .update({
          benachrichtigung_status: 'fehler',
          mail_modus: emailConfig.mode,
          benachrichtigung_fehler: detail,
        })
        .eq('id', inquiryId);
      if (updateError) console.error('Kontaktstatus konnte nicht aktualisiert werden:', updateError);
    }
  }

  // Send the applicant receipt even when the independent internal notification failed.
  let confirmationStatus;
  if (teamRegistration) {
    const event = registrationEvent ?? GIRLS_CUP_EVENT;
    const eventPath = topic === GIRLS_CUP_EVENT.topic ? 'bodensee-indoor-girls-cup'
      : topic === URMEL_EVENT.topic ? 'urmel-bambini-spieltag' : 'weihnachts-bambini-spieltag';
    const eventUrl = `https://bsvnordstern.de/erlebnis/${eventPath}/`;
    const [sponsors, promotions] = await Promise.all([
      loadYouthSponsors(), loadYouthPromotions({ currentEventUrl: eventUrl }),
    ]);
    const confirmation = buildEventConfirmation({
      event: {
        ...event,
        url: eventUrl,
        ...(girlsRegistration ? { nextSteps: 'Die genauen Startzeiten und den Spielplan schicken wir euch rechtzeitig vor dem Turnier zu.' } : {}),
      },
      firstName, lastName, email, phone, reference: inquiryId,
      details: teamRegistration.confirmationDetails, notes: teamRegistration.confirmationNotes,
      outcome: teamRegistration.outcome,
      replyTo: recipient.emails[0],
      sponsors, promotions,
      payment: teamRegistration.paymentAmount ? tournamentPayment({
        event, clubName, reference: inquiryId,
        amount: teamRegistration.paymentAmount,
      }) : null,
    });
    confirmationStatus = await deliverEventConfirmation({
      db: supabase, table: 'contact_anfragen', id: inquiryId,
      message: confirmation, mode: emailConfig.mode, sendEmail,
    });
  } else if (youthReceipt) {
    const [sponsors, promotions] = await Promise.all([loadYouthSponsors(), loadYouthPromotions()]);
    confirmationStatus = await deliverEventConfirmation({
      db: supabase, table: 'contact_anfragen', id: inquiryId,
      message: buildYouthReceipt({ topic, email, sponsors, promotions }),
      mode: emailConfig.mode, sendEmail,
    });
  }

  if (notificationStatus === 'fehler') {
    return json({
      ok: false,
      saved: true,
      notificationStatus: 'fehler',
      confirmationStatus,
      message: teamRegistration
        ? 'Eure Anmeldung wurde gespeichert, aber die E-Mail an die Organisation konnte nicht versendet werden. Bitte meldet euch über den Kontakt zur Organisation. Sendet die Anmeldung nicht erneut ab.'
        : confirmationStatus
          ? 'Deine Anfrage wurde gespeichert. Die Weiterleitung an das zuständige Team ist fehlgeschlagen. Bitte sende die Anfrage nicht erneut ab.'
          : 'Deine Anfrage wurde gespeichert, die E-Mail konnte aber noch nicht versendet werden. Bitte versuche es später erneut.',
    }, 503, origin);
  }

  const successMessage = teamRegistration?.successMessage ?? (bambini ? BAMBINI_SUCCESS_MESSAGE : girlsRegistration ? GIRLS_CUP_SUCCESS_MESSAGE : 'Vielen Dank! Deine Nachricht wurde erfolgreich gesendet.');
  return json({
    ok: true, saved: true, mailMode: emailConfig.mode, notificationStatus, confirmationStatus, inquiryId,
    message: confirmationStatus === 'fehler'
      ? teamRegistration
        ? `${successMessage} Die Bestätigungsmail konnte leider nicht versendet werden. Eure Anmeldung ist gespeichert; bitte sendet sie nicht erneut ab. Bei Rückfragen erreicht ihr Jérôme Ernsberger über unsere Kontaktseite.`
        : 'Deine Anfrage ist eingegangen. Wir konnten dir leider keine Bestätigungsmail schicken. Bitte sende die Anfrage nicht erneut ab.'
      : successMessage,
  }, 201, origin);
});
