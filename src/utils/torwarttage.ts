import { parseGermanDate } from '../../supabase/functions/_shared/form-dates.mjs';
import { prepareKeeperParticipant } from '../../supabase/functions/contact-request/torwarttage-participant.mjs';
import { campRates, earlyRates, regularFrom, regularRates } from '../../supabase/functions/_shared/torwarttage-rates.mjs';
export { campRates, earlyRates, regularRates };

// The site is statically built. Refresh open tabs and pages restored from browser history.
export function watchCampRates(update: () => void) {
  function schedule() {
    update();
    const remaining = regularFrom - Date.now();
    if (remaining > 0) window.setTimeout(schedule, Math.min(remaining, 2_147_483_647));
  }
  schedule();
  window.addEventListener('pageshow', update);
  window.addEventListener('focus', update);
  document.addEventListener('visibilitychange', update);
}

// The age groups are recommendations. The club also offers both days together.
export const campOptions = [
  { key: 'basic', name: 'BASIC', date: '30. März', ages: '7 bis 10 Jahre', rate: 'single' },
  { key: 'top', name: 'TOP', date: '31. März', ages: '10 bis 14 Jahre', rate: 'single' },
  { key: 'both', name: 'BASIC + TOP', date: '30. und 31. März', ages: 'Beide Tage', rate: 'both' },
] as const;

type CampDay = 'basic' | 'top';
export type CampPlaces = Record<CampDay, boolean> & { remaining?: Record<CampDay, number> };
type CampChoice = typeof campOptions[number]['key'];
type CampAllocations = Partial<Record<CampDay, 'reserved' | 'waiting'>>;

export const campEndpoint = import.meta.env?.PUBLIC_CONTACT_FORM_ENDPOINT
  || 'https://avbkhyptztqitlgqnajn.supabase.co/functions/v1/contact-request';

export function campNotice({ basic, top }: CampPlaces) {
  if (basic && top) return '';
  if (!basic && !top) return 'Beide Tage sind ausgebucht. Ihr könnt euer Kind auf die Warteliste setzen.';
  return `${basic ? 'TOP' : 'BASIC'} ist ausgebucht. Für diesen Tag ist die Warteliste offen. Für ${basic ? 'BASIC' : 'TOP'} gibt es noch Plätze.`;
}

export function waitingLabel(places: CampPlaces, choice: CampChoice) {
  if (choice === 'both' && places.basic !== places.top) {
    return places.basic ? 'BASIC frei · TOP Warteliste' : 'BASIC Warteliste · TOP frei';
  }
  const free = choice === 'both' ? places.basic && places.top : places[choice];
  return free ? '' : 'Ausgebucht · Warteliste';
}

export function remainingLabel(places: CampPlaces, choice: CampChoice) {
  // A two-day booking uses one seat on each day, not a separate pool of places.
  const counts = places.remaining;
  if (!counts || waitingLabel(places, choice)) return '';
  const values = choice === 'both' ? [counts.basic, counts.top] : [counts[choice]];
  if (!values.every(n => Number.isInteger(n) && n >= 1 && n <= 10)) return '';
  const count = Math.min(...values);
  if (count === 10) return 'Alle 10 Plätze frei';
  if (count === 1) return 'Nur noch 1 Platz frei';
  return `Noch ${count} von 10 Plätzen frei`;
}

// Only a preview. The server allocates each day when the registration is saved.
export function campSelection(places: CampPlaces | null, choice?: string) {
  if (places && choice === 'both' && places.basic !== places.top) {
    const free = places.basic ? 'BASIC' : 'TOP';
    const full = places.basic ? 'TOP' : 'BASIC';
    return {
      waiting: false,
      description: `Ihr meldet euer Kind für ${free} an und setzt es für ${full} auf die Warteliste.`,
      submitLabel: 'Anmeldung und Wartelisteneintrag senden',
      voucherHint: `Aktuell ist ein Gutschein nur für ${free} möglich. Wir prüfen die Plätze beim Absenden.`,
    };
  }
  const waiting = !!places && (choice === 'basic' || choice === 'top'
    ? !places[choice] : !places.basic && !places.top);
  return {
    waiting,
    description: waiting ? 'Ihr erhaltet eine Nachricht, wenn ein Platz frei wird.' : '',
    submitLabel: waiting ? 'Auf die Warteliste setzen' : 'Anmeldung an den BSV senden',
    voucherHint: waiting ? 'Für Wartelistenplätze gibt es keinen Gutschein.' : '',
  };
}

export function campReceipt(allocations?: CampAllocations) {
  const lines = ['Danke! Eure Anmeldung ist eingegangen.'];
  for (const day of ['basic', 'top'] as const) {
    if (allocations?.[day] === 'waiting') lines.push(`${day.toUpperCase()} ist ausgebucht. Euer Kind steht auf der Warteliste.`);
    if (allocations?.[day] === 'reserved') lines.push(`${day.toUpperCase()} · Ein Platz ist für euer Kind reserviert.`);
  }
  return lines.join('\n');
}

type MailStatus = 'versendet' | 'fehler';
type CampResponse = {
  ok?: boolean;
  saved?: boolean;
  keeperAllocations?: CampAllocations;
  notificationStatus?: MailStatus;
  confirmationStatus?: MailStatus;
  voucherStatus?: 'included' | 'waiting';
  mailMode?: 'live' | 'test';
};

export function savedCampReceipt(result: CampResponse, httpOk: boolean) {
  // A failed club notification can return HTTP 503 after the places were allocated.
  if (!result.saved && !(httpOk && result.ok)) return null;
  if (result.mailMode === 'test') {
    return { message: 'Testanmeldung gespeichert. Es wurde kein echter Platz belegt und keine Bestätigung an die angegebene Adresse versendet.', needsContact: false };
  }

  const lines = [campReceipt(result.keeperAllocations), ''];
  const clubFailed = result.notificationStatus === 'fehler' || !httpOk || result.ok === false;
  const confirmationFailed = result.confirmationStatus === 'fehler';
  if (result.confirmationStatus === 'versendet') {
    lines.push('Wir haben euch die Anmeldebestätigung per E-Mail geschickt.');
    if (result.voucherStatus === 'included') {
      lines.push('Den PDF-Link zum Geschenkgutschein für die reservierten Camptage findet ihr in der Bestätigungsmail.');
    } else if (result.voucherStatus === 'waiting') {
      lines.push('Für Wartelistenplätze gibt es keinen Geschenkgutschein.');
    }
  } else if (confirmationFailed) {
    lines.push('Wir konnten euch die Anmeldebestätigung nicht per E-Mail schicken.');
  }
  if (clubFailed) lines.push('Die E-Mail an das Organisationsteam konnte nicht versendet werden.');

  const needsContact = clubFailed || confirmationFailed;
  if (needsContact) {
    lines.push('Eure Anmeldung ist gespeichert. Bitte meldet euch bei uns und sendet das Formular nicht erneut ab.');
  } else {
    const allocations = Object.values(result.keeperAllocations ?? {});
    if (allocations.includes('reserved') && result.confirmationStatus === 'versendet') {
      lines.push('Den Beitrag für die reservierten Tage und die Bankverbindung unseres Jugendkontos findet ihr in der Bestätigungsmail.');
    }
    if (allocations.includes('waiting')) {
      lines.push('Für Wartelistenplätze ist keine Zahlung nötig. Wir melden uns, wenn ein Platz frei wird.');
    }
  }
  return { message: lines.join('\n'), needsContact };
}

// The homepage card and the registration page show the same public availability.
export async function refreshCampPlaces(): Promise<CampPlaces | null> {
  const url = new URL(campEndpoint, location.href);
  url.searchParams.set('action', 'torwarttage-2027');
  let places: CampPlaces | null = null;
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    const data = await response.json();
    if (response.ok && data.ok && typeof data.basic === 'boolean' && typeof data.top === 'boolean') {
      places = { basic: data.basic, top: data.top, remaining: data.remaining };
    }
  } catch {
    // Registration stays available. The final allocation always comes from the database.
  }
  const notice = places ? campNotice(places) : '';
  for (const banner of document.querySelectorAll<HTMLElement>('[data-keeper-notice]')) {
    banner.textContent = notice;
  }
  return places;
}

export function makeCampRequest(data: FormData, now = Date.now()) {
  const rates = campRates(now);
  const field = (name: string) => String(data.get(name) ?? '').trim().replace(/[\r\n]+/g, ' ');
  const choice = campOptions.find(option => option.key === field('days'));
  if (!choice) throw new Error('Bitte wählt einen oder beide Camptage aus.');
  const required = ['firstName', 'lastName', 'email', 'phone', 'childName', 'birthDate', 'shirtSize', 'shirtNumber', 'shirtName'];
  if (required.some(key => !field(key)) || field('firstName').length < 2 || field('lastName').length < 2) {
    throw new Error('Bitte füllt alle Pflichtfelder aus.');
  }
  const participant = prepareKeeperParticipant({
    childName: data.get('childName'), birthDate: parseGermanDate(data.get('birthDate')),
  }, new Date(now));
  if (participant.error) throw new Error(participant.error);
  if (data.get('consent') !== 'on') throw new Error('Bitte bestätigt die Datenschutzhinweise.');
  return {
    topic: 'torwarttage-2027',
    ...(data.get('giftVoucher') === 'on' ? { giftVoucher: true } : {}),
    childName: participant.childName, birthDate: participant.birthDate,
    firstName: field('firstName'), lastName: field('lastName'), email: field('email'), phone: field('phone'),
    website: field('website'), privacyAccepted: true,
    captchaToken: field('captchaToken'), captchaAnswer: field('captchaAnswer'),
    message: [
      'Anmeldung · Nordstern Torwarttage 2027',
      `Auswahl: ${choice.name} · ${choice.date} 2027`,
      `Teilnahmebeitrag: ${rates[choice.rate]} € (${rates === earlyRates ? 'Frühbucherpreis' : 'regulärer Preis'})`,
      participant.line,
      `Trikot: Größe ${field('shirtSize')} · Nummer ${field('shirtNumber')} · Aufdruck ${field('shirtName')}`,
      `Vegetarisches Mittagessen: ${data.has('vegetarian') ? 'Ja' : 'Nein'}`,
      data.has('callback') ? 'Bitte ruft uns wegen der Verpflegung an.' : '',
    ].filter(Boolean).join('\n'),
  };
}
