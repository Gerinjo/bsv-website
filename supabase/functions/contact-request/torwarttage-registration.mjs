import { YOUTH_TREASURY } from '../_shared/tournament-payment.mjs';
import { campRates, earlyRates } from '../_shared/torwarttage-rates.mjs';
import { berlinToday } from '../_shared/form-dates.mjs';
import { buildYouthPromotions } from '../_shared/youth-promotions.mjs';
import { prepareKeeperParticipant } from './torwarttage-participant.mjs';
import { bsvEmailDocument } from '../_shared/club-email.mjs';
import { deliverEventConfirmation } from '../_shared/event-confirmation.mjs';
import { deliverTournamentNotification } from '../_shared/tournament-notification.mjs';
import { buildYouthSponsorFooter } from '../_shared/youth-sponsors.mjs';

const event = 'Nordstern Torwarttage 2027';
const schedule = 'https://bsvnordstern.de/erlebnis/torwartcamp/#ablauf';
const dates = { basic: '30. März 2027', top: '31. März 2027' };
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
})[c]);

function keeperVoucher(days, now) {
  const reserved = days.filter(day => !day.waiting);
  if (!reserved.length) {
    const text = 'Für einen Wartelistenplatz können wir noch keinen Geschenkgutschein ausstellen.';
    return { status: 'waiting', html: `<p>${text}</p>`, text };
  }
  const choice = reserved.length === 2 ? 'beide' : reserved[0].name === 'BASIC' ? 'basic' : 'top';
  const design = berlinToday(now) < '2026-12-24' ? 'weihnachten' : 'bsv';
  const url = `https://bsvnordstern.de/dokumente/gutscheine/torwarttage-2027-${choice}-${design}.pdf`;
  const selection = reserved.map(day => day.name).join(' + ');
  const title = 'Euer Geschenkgutschein für ' + selection;
  const scope = reserved.length < days.length
    ? `Der Gutschein gilt nur für ${selection} am ${reserved[0].date}. `
    : '';
  const instructions = scope + 'Ihr könnt die Felder „Für“ und „Von“ direkt im PDF ausfüllen oder nach dem Ausdrucken von Hand ergänzen.';
  const label = 'Gutschein als PDF öffnen';
  return {
    status: 'included',
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0;">
      <tr><td bgcolor="#f3f6f3" style="background:#f3f6f3;border-radius:10px;padding:20px;">
        <h2 style="margin:0 0 8px;color:#164f32;font-size:20px;line-height:1.3;">${title}</h2>
        <p style="margin:0 0 16px;">${instructions}</p>
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td bgcolor="#164f32" align="center" style="background:#164f32;border-radius:6px;">
            <a href="${url}" style="display:block;padding:12px 18px;font-weight:bold;text-decoration:none;color:#ffffff;">${label} ↗</a>
          </td>
        </tr></table>
      </td></tr></table>`,
    text: [title, instructions, label + '\n' + url].join('\n\n'),
  };
}

// Calculate from the server's receipt time and actual allocations, never from the browser's price line.
function keeperPayment(days, reference, now) {
  const reserved = days.filter(day => !day.waiting);
  if (!reserved.length) return null;

  const rates = campRates(now.getTime());
  const amount = rates[reserved.length === 2 ? 'both' : 'single'];
  const tariff = rates === earlyRates ? 'Frühbucherpreis' : 'regulärer Preis';
  const selection = reserved.map(day => day.name).join(' + ');
  const { accountHolder, bank, iban, bic } = YOUTH_TREASURY;
  const purpose = `Torwarttage 2027 / ${selection} / ${reference.slice(1)}`;
  const instruction = `Bitte überweist ${amount} € für ${selection} auf das Jugendkonto des BSV.${reserved.length < days.length ? ' Für den Wartelistenplatz ist keine Zahlung nötig.' : ''}`;
  const fields = [
    ['Kontoinhaber', accountHolder], ['IBAN', iban.replace(/(.{4})(?=.)/g, '$1 ')],
    ['BIC', bic], ['Bank', bank], ['Verwendungszweck', purpose],
  ];
  const title = `Teilnahmebeitrag · ${amount} €`;
  return {
    detail: `Teilnahmebeitrag: ${amount} € (${tariff}) · ${selection}\nVerwendungszweck: ${purpose}`,
    text: [title, instruction, ...fields.map(([label, value]) => label + ': ' + value)].join('\n'),
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:22px 0;">
      <tr><td bgcolor="#f3f6f3" style="padding:18px;background:#f3f6f3;border-left:4px solid #164f32;overflow-wrap:anywhere;">
        <h2 style="margin:0 0 8px;font-size:20px;line-height:1.3;color:#164f32;">${title}</h2>
        <p style="margin:0 0 14px;">${instruction}</p>
        ${fields.map(([label, value]) => `<p style="margin:8px 0 0;line-height:1.45;"><span style="font-size:13px;color:#3f5146;">${label}</span><br><strong>${escapeHtml(value)}</strong></p>`).join('')}
      </td></tr></table>`,
  };
}

// Only the database allocation determines which days we can confirm.
// Use only the validated participant label in the subjects. Leave other form details in the club copy.
export function buildKeeperRegistration({
  id, allocations, recipients, firstName, lastName, email, phone, childName, birthDate, message, sponsors,
  promotions = buildYouthPromotions(), giftVoucher = false, now = new Date(),
}) {
  const participant = prepareKeeperParticipant({ childName, birthDate, message });
  if (participant.error) throw new Error(participant.error);
  const days = Object.keys(dates).filter(day => allocations?.[day]).map(day => ({
    name: day.toUpperCase(), date: dates[day], waiting: allocations[day] === 'waiting',
  }));
  if (!days.length || Object.values(allocations).some(value => !['waiting', 'reserved'].includes(value))) {
    throw new Error('Ungültige Platzvergabe für die Torwarttage.');
  }
  const waiting = days.some(day => day.waiting);
  const reserved = days.some(day => !day.waiting);
  const names = days.map(day => day.name).join(' + ');
  const selection = reserved && waiting
    ? days.map(day => day.name + (day.waiting ? ' Warteliste' : ' reserviert')).join(', ')
    : names;
  const reference = '#' + id.slice(0, 8).toUpperCase();
  const dayLines = days.map(day => ({
    label: day.name + ' · ' + day.date,
    status: day.waiting ? 'Warteliste' : 'Platz reserviert',
    color: day.waiting ? '#805000' : '#164f32',
    background: day.waiting ? '#fff6db' : '#edf7ef',
  }));
  const summary = dayLines.map(day => day.label + ' – ' + day.status).join('\n');
  const summaryHtml = dayLines.map(day =>
    `<p style="margin:8px 0;padding:12px 16px;background:${day.background};color:${day.color};border-left:4px solid ${day.color};">${day.label}<br><strong>${day.status}</strong></p>`
  ).join('');
  const footer = buildYouthSponsorFooter(sponsors);
  const render = (title, intro, details, extra = '') => bsvEmailDocument({
    title, subtitle: event, preheader: summary.replaceAll('\n', ' · '),
    bodyRows: `<tr><td class="bsv-email-content" style="padding:24px;line-height:1.6;overflow-wrap:anywhere;">
      ${intro}${summaryHtml}${details}
      <p style="margin:22px 0 0;font-size:13px;color:#526357;">Anmeldenummer ${escapeHtml(reference)}</p>
    </td></tr>${footer.html}${extra}`,
  });

  const clubFields = [
    ['Erziehungsberechtigte Person', firstName + ' ' + lastName],
    ['E-Mail', email], ['Telefon', phone || 'nicht angegeben'],
  ];
  const payment = keeperPayment(days, reference, now);
  // Replace the form's quoted price with the actual charge in the club copy as well.
  const details = [payment?.detail ?? 'Für Wartelistenplätze ist keine Zahlung nötig.',
    ...message.split('\n').slice(3)].join('\n').trim();
  const notification = {
    to: recipients, reply_to: email,
    subject: `Neue Anmeldung | ${event} – ${selection}${reserved ? '' : ' · Warteliste'} · ${participant.subject} · ${reference}`,
    html: render('Neue Anmeldung', '', `
      <h2 style="margin:24px 0 8px;color:#164f32;font-size:19px;">Angaben zur Teilnahme</h2>
      <p style="margin:0;">${escapeHtml(details).replaceAll('\n', '<br>')}</p>
      <h2 style="margin:24px 0 8px;color:#164f32;font-size:19px;">Kontakt zur Familie</h2>
      ${clubFields.map(([name, value]) => `<p style="margin:0 0 8px;"><strong>${name}</strong><br>${escapeHtml(value)}</p>`).join('')}`),
    text: [
      'Neue Anmeldung | ' + event, summary, 'Angaben zur Teilnahme\n' + details,
      clubFields.map(([name, value]) => name + ': ' + value).join('\n'), 'Anmeldenummer ' + reference,
    ].join('\n\n') + footer.text,
  };

  const voucher = giftVoucher === true ? keeperVoucher(days, now) : null;
  const title = reserved ? 'Anmeldebestätigung' : 'Wartelistenbestätigung';
  const thanks = 'Vielen Dank für eure Anmeldung zu den Nordstern Torwarttagen 2027!';
  const info = [
    waiting && 'Für Tage auf der Warteliste melden wir uns bei euch, sobald ein Platz frei wird.',
    !reserved && 'Für Wartelistenplätze ist keine Zahlung nötig.',
    'Das Training findet von 09:30 bis 17:00 Uhr auf dem Sportplatz des BSV Nordstern statt (Schlesierstraße 43, 78315 Radolfzell).',
    'Bei Fragen könnt ihr direkt auf diese E-Mail antworten.',
  ].filter(Boolean);
  const closing = 'Sportliche Grüße\nStefan Gastaudo und die Jugendleitung des BSV Nordstern';
  const confirmation = {
    to: email, reply_to: recipients[0],
    subject: `${title} | ${event} – ${selection} · ${participant.subject}`,
    html: render(reserved ? 'Anmeldung bestätigt' : 'Warteliste bestätigt', `<p style="margin:0 0 16px;">${thanks}</p>`, `
      ${voucher?.html ?? ''}${payment?.html ?? ''}${info.map(line => `<p>${line}</p>`).join('')}
      <p><a style="color:#164f32;font-weight:bold;" href="${schedule}">Tagesabläufe ansehen</a></p>
      <p>${closing.replace('\n', '<br>')}</p>`, promotions.html),
    text: [title, thanks, summary, ...(voucher ? [voucher.text] : []), ...(payment ? [payment.text] : []), ...info, 'Tagesabläufe ansehen\n' + schedule, closing, 'Anmeldenummer ' + reference].join('\n\n') + footer.text + promotions.text,
  };
  return { notification, confirmation, ...(voucher ? { voucherStatus: voucher.status } : {}) };
}

export async function deliverKeeperRegistration({ db, mode, sendEmail, ...registration }) {
  const { id } = registration;
  const { notification, confirmation, voucherStatus } = buildKeeperRegistration(registration);
  const delivery = {
    db, table: 'contact_anfragen', id, mode,
    // Both deliveries have up to three attempts within the form's timeout.
    sendEmail: (message, options) => sendEmail(message, { ...options, timeoutMs: 6000 }),
  };
  const [notificationStatus, confirmationStatus] = await Promise.all([
    deliverTournamentNotification({
      ...delivery, message: notification, idempotencyKey: `torwarttage-registration/${mode}/${id}`,
    }),
    deliverEventConfirmation({ ...delivery, message: confirmation }),
  ]);
  return { notificationStatus, confirmationStatus, ...(voucherStatus ? { voucherStatus } : {}) };
}
