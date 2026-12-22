// Midnight in Radolfzell, independent of the visitor's time zone.
const regularFrom = Date.parse('2027-01-01T00:00:00+01:00');
export const earlyRates = { single: 65, both: 100 } as const;
export const regularRates = { single: 70, both: 109 } as const;

export function campRates(now = Date.now()) {
  return now < regularFrom ? earlyRates : regularRates;
}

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

export type CampPlaces = { basic: boolean; top: boolean };
type CampChoice = typeof campOptions[number]['key'];
type CampAllocations = Partial<Record<keyof CampPlaces, 'reserved' | 'waiting'>>;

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

export function campReceipt(allocations?: CampAllocations) {
  const lines = ['Danke! Eure Anmeldung ist eingegangen.'];
  for (const day of ['basic', 'top'] as const) {
    if (allocations?.[day] === 'waiting') lines.push(`${day.toUpperCase()} ist ausgebucht. Euer Kind steht auf der Warteliste.`);
    if (allocations?.[day] === 'reserved') lines.push(`${day.toUpperCase()} · Ein Platz ist für euer Kind reserviert.`);
  }
  return lines.join('\n');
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
      places = { basic: data.basic, top: data.top };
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
  const required = ['firstName', 'lastName', 'email', 'phone', 'childName', 'birthYear', 'shirtSize', 'shirtNumber', 'shirtName'];
  if (required.some(key => !field(key)) || field('firstName').length < 2 || field('lastName').length < 2) {
    throw new Error('Bitte füllt alle Pflichtfelder aus.');
  }
  if (data.get('consent') !== 'on') throw new Error('Bitte bestätigt die Datenschutzhinweise.');
  return {
    topic: 'torwarttage-2027',
    firstName: field('firstName'), lastName: field('lastName'), email: field('email'), phone: field('phone'),
    website: field('website'), privacyAccepted: true,
    captchaToken: field('captchaToken'), captchaAnswer: field('captchaAnswer'),
    message: [
      'Anmeldung · Nordstern Torwarttage 2027',
      `Auswahl: ${choice.name} · ${choice.date} 2027`,
      `Teilnahmebeitrag: ${rates[choice.rate]} € (${rates === earlyRates ? 'Frühbucherpreis' : 'regulärer Preis'})`,
      `Kind: ${field('childName')} · Jahrgang ${field('birthYear')}`,
      `Trikot: Größe ${field('shirtSize')} · Nummer ${field('shirtNumber')} · Aufdruck ${field('shirtName')}`,
      `Vegetarisches Mittagessen: ${data.has('vegetarian') ? 'Ja' : 'Nein'}`,
      data.has('callback') ? 'Bitte ruft uns wegen der Verpflegung an.' : '',
    ].filter(Boolean).join('\n'),
  };
}
