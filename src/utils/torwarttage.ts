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
