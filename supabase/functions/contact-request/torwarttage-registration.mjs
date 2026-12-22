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

// Only the database allocation determines which days we can confirm.
// Use only the validated participant label in the subjects. Leave other form details in the club copy.
export function buildKeeperRegistration({
  id, allocations, recipients, firstName, lastName, email, phone, childName, birthDate, message, sponsors,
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
  const render = (title, intro, details) => bsvEmailDocument({
    title, subtitle: event, preheader: summary.replaceAll('\n', ' · '),
    bodyRows: `<tr><td class="bsv-email-content" style="padding:24px;line-height:1.6;overflow-wrap:anywhere;">
      ${intro}${summaryHtml}${details}
      <p style="margin:22px 0 0;font-size:13px;color:#526357;">Anmeldenummer ${escapeHtml(reference)}</p>
    </td></tr>${footer.html}`,
  });

  const clubFields = [
    ['Erziehungsberechtigte Person', firstName + ' ' + lastName],
    ['E-Mail', email], ['Telefon', phone || 'nicht angegeben'],
  ];
  // The form's first two lines repeat the heading and selected days.
  const details = message.split('\n').slice(2).join('\n').trim();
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

  const title = reserved ? 'Anmeldebestätigung' : 'Wartelistenbestätigung';
  const thanks = 'Vielen Dank für eure Anmeldung zu den Nordstern Torwarttagen 2027!';
  const info = [
    waiting && 'Für Tage auf der Warteliste melden wir uns bei euch, sobald ein Platz frei wird.',
    reserved && 'Bitte wartet mit der Überweisung, bis ihr die Zahlungsinformationen vom BSV erhaltet.',
    'Das Training findet von 09:30 bis 17:00 Uhr auf dem Sportplatz des BSV Nordstern statt (Schlesierstraße 43, 78315 Radolfzell).',
    'Bei Fragen könnt ihr direkt auf diese E-Mail antworten.',
  ].filter(Boolean);
  const closing = 'Sportliche Grüße\nStefan Gastaudo und die Jugendleitung des BSV Nordstern';
  const confirmation = {
    to: email, reply_to: recipients[0],
    subject: `${title} | ${event} – ${selection} · ${participant.subject}`,
    html: render(reserved ? 'Anmeldung bestätigt' : 'Warteliste bestätigt', `<p style="margin:0 0 16px;">${thanks}</p>`, `
      ${info.map(line => `<p>${line}</p>`).join('')}
      <p><a style="color:#164f32;font-weight:bold;" href="${schedule}">Tagesabläufe ansehen</a></p>
      <p>${closing.replace('\n', '<br>')}</p>`),
    text: [title, thanks, summary, ...info, 'Tagesabläufe ansehen\n' + schedule, closing, 'Anmeldenummer ' + reference].join('\n\n') + footer.text,
  };
  return { notification, confirmation };
}

export async function deliverKeeperRegistration({ db, mode, sendEmail, ...registration }) {
  const { id } = registration;
  const { notification, confirmation } = buildKeeperRegistration(registration);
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
  return { notificationStatus, confirmationStatus };
}
