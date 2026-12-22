type Activity = { time: string; title: string; detail?: string };

const welcome = { time: '09:30', title: 'Begrüßung' };
const lunch = { time: '12:30', title: 'Gemeinsames Mittagessen' };
const finish = [
  { time: '15:15', title: 'Obstpause' },
  { time: '16:30', title: 'Finale des Torwart-Battles', detail: 'Eltern sind zum Anfeuern herzlich willkommen!' },
  { time: '17:00', title: 'Siegerehrung und Verabschiedung' },
];

export const keeperSchedules: Record<'basic' | 'top', Activity[]> = {
  basic: [
    welcome,
    { time: '09:45', title: '1. Einheit · Grundlagen',
      detail: 'Aufwärmspiele und Gruppeneinteilung. Danach üben wir das Rollen, Werfen und Fangen sowie das Halten flacher Bälle.' },
    lunch,
    { time: '13:30', title: '2. Einheit · Halbhohe Bälle und Eins gegen Eins' },
    { time: '14:30', title: '3. Einheit · Torwart-Battle' },
    ...finish,
  ],
  top: [
    welcome,
    { time: '10:00', title: '1. Einheit · Grundlagen auffrischen',
      detail: 'Aufwärmspiele, Gruppeneinteilung und Wiederholung der Grundlagen.' },
    { time: '10:30', title: '2. Einheit · Abdrücken und komplexe Übungsformen' },
    lunch,
    { time: '13:30', title: '3. Einheit · Hohe Bälle und Luftkampf' },
    { time: '14:30', title: '4. Einheit · Torwart-Battle' },
    ...finish,
  ],
};
