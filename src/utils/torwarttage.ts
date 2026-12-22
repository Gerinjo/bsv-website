// The age groups are recommendations. The club also offers both days together.
export const campOptions = [
  { key: 'basic', name: 'BASIC', date: '30. März', ages: '7 bis 10 Jahre', price: null },
  { key: 'top', name: 'TOP', date: '31. März', ages: '10 bis 14 Jahre', price: null },
  { key: 'both', name: 'BASIC + TOP', date: '30. und 31. März', ages: 'Beide Tage', price: 109 },
] as const;

export function makeCampRequest(data: FormData) {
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
      choice.price === null ? 'Unverbindliche Vormerkung · Nordstern Torwarttage 2027' : 'Anmeldung · Nordstern Torwarttage 2027',
      `Auswahl: ${choice.name} · ${choice.date} 2027`,
      choice.price === null ? 'Einzelpreis noch zu bestätigen' : `Teilnahmebeitrag: ${choice.price} €`,
      `Kind: ${field('childName')} · Jahrgang ${field('birthYear')}`,
      `Trikot: Größe ${field('shirtSize')} · Nummer ${field('shirtNumber')} · Aufdruck ${field('shirtName')}`,
      `Vegetarisches Mittagessen: ${data.has('vegetarian') ? 'Ja' : 'Nein'}`,
      data.has('callback') ? 'Bitte ruft uns wegen der Verpflegung an.' : '',
    ].filter(Boolean).join('\n'),
  };
}
