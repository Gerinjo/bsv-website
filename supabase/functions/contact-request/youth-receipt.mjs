import { buildYouthPromotions } from '../_shared/youth-promotions.mjs';
import { bsvEmailDocument } from '../_shared/club-email.mjs';
import { buildYouthSponsorFooter } from '../_shared/youth-sponsors.mjs';

const youthTopics = new Set(['youth', 'youth-leadership', 'youth-parents', 'youth-finance', 'goalkeeping']);
const youthTeamInquiry = /^team--jugend--[a-z0-9]+(?:-{1,2}[a-z0-9]+)*--(?:general|trial)$/;

export function shouldSendYouthReceipt({ topic, email, recipients }) {
  if (!youthTopics.has(topic) && !youthTeamInquiry.test(topic)) return false;
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) || /@bsvnordstern\.de$/i.test(email)) return false;
  return !recipients.some(recipient => recipient.toLowerCase() === email.toLowerCase());
}

// The address is supplied by the visitor. The receipt must not repeat form data or expose private team addresses.
export function buildYouthReceipt({ topic, email, sponsors = [], promotions = buildYouthPromotions() }) {
  const trial = topic.endsWith('--trial');
  const subject = trial ? 'Deine Anfrage zum Probetraining'
    : topic === 'goalkeeping' ? 'Deine Anfrage zum Torwarttraining' : 'Deine Nachricht an die Jugendabteilung';
  const receipt = `${subject} ist bei uns eingegangen.`;
  const nextStep = trial ? 'Bitte warte auf die Rückmeldung des Trainerteams, bevor du zum Training kommst.' : '';
  const message = [receipt, nextStep].filter(Boolean).join(' ');
  const title = 'Danke für deine Nachricht!';
  const signature = 'Dein Jugendteam vom BSV Nordstern';
  const footer = buildYouthSponsorFooter(sponsors);
  return {
    to: email,
    subject: `${subject} – BSV Nordstern`,
    html: bsvEmailDocument({
      title,
      preheader: receipt,
      bodyRows: `<tr><td class="bsv-email-content" style="padding:28px 24px;font-size:16px;line-height:1.7;">
        <p style="margin:0 0 16px;">${message}</p>
        <p style="margin:0;">Viele Grüße<br><strong>${signature}</strong></p>
      </td></tr>${footer.html}${promotions.html}`,
    }),
    text: `${title}\n\n${message}\n\nViele Grüße\n${signature}${footer.text}${promotions.text}`,
  };
}
