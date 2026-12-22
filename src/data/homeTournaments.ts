import { URMEL_EVENT } from '../../supabase/functions/_shared/urmel-event.mjs';
import { goalkeeperCamp, jakoCamp } from './camps';
import { girlsCup } from './girlsCup';
import { urmelGallery } from './urmelImages';
import type { EventGallery } from './eventGallery';

export interface HomeTournament {
  id: string;
  eventId?: string;
  name: string;
  shortName: string;
  category: string;
  isoDate: string;
  endDate?: string;
  heading: string;
  emphasis: string;
  intro: string;
  logo: { src: string; alt: string; whiteBackground?: boolean };
  gallery?: EventGallery;
  photo?: { src: string; alt: string; caption: string; width: number; height: number; fit?: 'contain' | 'players' | 'hall' };
  facts: { label: string; value: string; wide?: boolean }[];
  href: string;
  actionLabel: string;
  signup?: boolean;
  soldOut?: boolean;
}

const crest = { src: '/images/verein/wappen/bsv-nordstern.png', alt: 'BSV Nordstern Radolfzell' };
const sportplatz = { label: 'Spielort', value: 'BSV-Sportgelände · Schlesierstraße 43, Radolfzell', wide: true };

export const homeTournaments: HomeTournament[] = [
  {
    id: girlsCup.id, eventId: '1e6c599f-4087-4987-91c3-3fd4073d9585',
    name: girlsCup.title, shortName: 'Girls Cup', category: 'Juniorinnen · Futsal',
    isoDate: girlsCup.days[0].isoDate, endDate: girlsCup.days[1].isoDate,
    heading: 'Bodensee', emphasis: 'Indoor Girls Cup 2027',
    intro: 'Am Samstag spielen die E- und D-Juniorinnen, am Sonntag die C- und B-Juniorinnen. Kommt zum Anfeuern in die Unterseesporthalle!',
    logo: crest, soldOut: girlsCup.soldOut,
    photo: { src: girlsCup.artwork, alt: 'Turniermotiv des Bodensee Indoor Girls Cup 2027', caption: girlsCup.supporter.credit, width: 1200, height: 800, fit: 'contain' },
    facts: [
      ...girlsCup.days.map(day => ({ label: day.weekday, value: day.divisions.join(' & ') })),
      { label: 'Spielort', value: `${girlsCup.venue} · ${girlsCup.address}`, wide: true },
    ],
    href: girlsCup.href, actionLabel: 'Turnierinfos & Mannschaften',
  },
  {
    id: goalkeeperCamp.id, name: goalkeeperCamp.name, shortName: 'Torwarttage',
    isoDate: goalkeeperCamp.isoDate, endDate: goalkeeperCamp.endDate,
    category: `Torwartcamp · Täglich ${goalkeeperCamp.hours}`, heading: 'Nordstern', emphasis: 'Torwarttage 2027',
    intro: 'Trainiere mit Stefan Gastaudo und seinem Team. Für BASIC und TOP gibt es jeweils 10 Plätze. Melde dich für einen oder beide Tage an.',
    logo: crest,
    photo: {
      src: goalkeeperCamp.image, alt: goalkeeperCamp.imageAlt, caption: 'Fangtraining beim Oster-Torwartcamp 2026 auf dem BSV-Sportplatz',
      width: goalkeeperCamp.imageWidth, height: goalkeeperCamp.imageHeight,
    },
    facts: [
      { label: '30. März · BASIC', value: '7 bis 10 Jahre' },
      { label: '31. März · TOP', value: '10 bis 14 Jahre' },
      sportplatz,
    ],
    href: goalkeeperCamp.href, actionLabel: 'Torwarttage & Anmeldung',
  },
  {
    id: jakoCamp.id, eventId: jakoCamp.eventId,
    name: jakoCamp.name, shortName: 'JAKO-Camp', category: 'Osterferien · Teamsport Bodensee',
    isoDate: jakoCamp.isoDate, endDate: jakoCamp.endDate,
    heading: 'JAKO Fußballcamp', emphasis: 'in den Osterferien',
    intro: 'Vier Tage Fußball mit JAKO und Teamsport Bodensee. Zum Start bekommt ihr ein Trikot mit eurem Namen, Hose, Stutzen, Trainingsball und Trinkflasche.',
    logo: { src: jakoCamp.logo, alt: 'JAKO', whiteBackground: true },
    photo: { src: jakoCamp.image, alt: jakoCamp.imageAlt, caption: 'JAKO Fußballcamp beim BSV Nordstern', width: 1920, height: 345, fit: 'players' },
    facts: [
      { label: 'Training', value: `Täglich ${jakoCamp.hours}` },
      { label: 'Preis', value: `${jakoCamp.fee} · ${jakoCamp.insuredFee} mit Rücktrittsversicherung` },
      sportplatz,
    ],
    href: jakoCamp.href, actionLabel: 'Campinfos & Anmeldung',
  },
  {
    id: 'urmel-cup', eventId: '3f828b10-26d5-4e05-b164-255feedfe66d',
    name: URMEL_EVENT.title, shortName: 'Urmel Cup', category: 'Bambini · Benefizturnier',
    isoDate: URMEL_EVENT.isoDate,
    heading: URMEL_EVENT.name, emphasis: URMEL_EVENT.motto,
    intro: URMEL_EVENT.charityNote,
    logo: { src: '/images/events/urmel/urmel-kinder-krebshilfe.webp', alt: 'Urmel Kinder-Krebshilfe e.V.', whiteBackground: true },
    gallery: urmelGallery,
    facts: [
      sportplatz,
      { label: 'Startzeiten', value: `${URMEL_EVENT.timeSlots.join(' · ')} Uhr` },
      { label: 'Startgebühr', value: `${URMEL_EVENT.fee} pro Team` },
    ],
    href: '/erlebnis/urmel-bambini-spieltag', actionLabel: 'Mannschaft anmelden', signup: true,
  },
  {
    id: 'zeller-grundschulturnier', eventId: 'd172d480-4e74-4f51-b5c6-ddeff01565c2',
    name: 'Zeller Grundschulturnier 2027', shortName: 'Grundschulturnier', category: 'Grundschulen · Fußball',
    isoDate: '2027-07-03',
    heading: 'Zeller', emphasis: 'Grundschulturnier',
    intro: 'Radolfzells Grundschulen und die Schulen der Ortsteile treten auf unserem Sportplatz an. Auch Kinder, die noch nie im Verein gespielt haben, können mit ihrer Schule dabei sein.',
    logo: crest,
    photo: { src: '/images/events/grundschulturnier/2026/gst-2026-024.webp', alt: 'Ein Kind schießt beim Zeller Grundschulturnier aufs Tor', caption: 'Zeller Grundschulturnier 2026', width: 1200, height: 800 },
    facts: [sportplatz, { label: 'Mit Unterstützung der', value: 'Bürgerstiftung Radolfzell', wide: true }],
    href: '/erlebnis/buergerstiftung-grundschulturnier', actionLabel: 'Zum Grundschulturnier',
  },
  {
    id: 'skechers-fussballschule', eventId: '8a397b00-52f4-4bcc-82a7-cb89c772e27c',
    name: 'SKECHERS Fußballschule mit Bernd Voss', shortName: 'SKECHERS-Camp', category: 'Sommerferien · Fußballcamp',
    isoDate: '2027-07-28', endDate: '2027-08-01',
    heading: 'SKECHERS', emphasis: 'Fußballschule',
    intro: 'Zum 20. Mal kommt die Fußballschule mit Bernd Voss nach Radolfzell. Feiert das Jubiläum mit uns und verbringt fünf Ferientage auf dem Fußballplatz.',
    logo: { src: '/images/partners/skechers-fussballschule-logo-white.svg', alt: 'SKECHERS Fußballschule' },
    photo: { src: 'https://maejihwjzxkmthjavgnx.supabase.co/storage/v1/object/public/club-event-public/8a397b00-52f4-4bcc-82a7-cb89c772e27c/184a7e4f-e6c6-4bc6-bafd-379885f36201.jpeg', alt: 'Kinder in roten Trikots dribbeln durch einen Parcours', caption: 'SKECHERS Fußballschule mit Bernd Voss', width: 406, height: 230 },
    facts: [sportplatz, { label: 'Dauer', value: 'Mittwoch bis Sonntag', wide: true }],
    href: '/erlebnis/skechers-fussballschule', actionLabel: 'Campinfos & Anmeldung',
  },
  {
    id: 'porsche-maedchencamp', eventId: '11b15861-4020-47c7-b57d-7c7d285fc87f',
    name: 'Porsche Mädchenfußballcamp 2027', shortName: 'Mädchencamp', category: 'Herbstferien · Hallenfußball',
    isoDate: '2027-11-02', endDate: '2027-11-04',
    heading: 'Mädchencamp', emphasis: 'mit den Kickers',
    intro: 'Die Porsche Fußballschule der Stuttgarter Kickers kommt in die Markolfhalle. Trainiert drei Tage mit euren Freundinnen. Ausstattung, Mittagessen und Getränke sind inklusive.',
    logo: crest,
    photo: { src: '/images/events/porsche-maedchenfussballcamp/2026/01-am-ball.webp', alt: 'Spielerinnen beim Aufwärmen in der Markolfhalle', caption: 'Mädchencamp 2026 in Markelfingen', width: 1600, height: 1600, fit: 'hall' },
    facts: [
      { label: 'Alter', value: 'Mädchen von 6 bis 14 Jahren' },
      { label: 'Training', value: 'Täglich 10–16 Uhr' },
      { label: 'Spielort', value: 'Markolfhalle in Markelfingen', wide: true },
    ],
    href: '/erlebnis/porsche-maedchenfussballcamp', actionLabel: 'Campinfos & Anmeldung',
  },
];
