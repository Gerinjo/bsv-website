import type { HomeTournament } from './homeTournaments';
import type { CalendarEvent } from '../utils/calendar';
import { upcomingYouthEvents } from '../utils/upcoming-youth-events.ts';

// Keep these files and IDs after a card leaves the homepage. Sent emails still use them.
// Coordinates are in the original photos, before resizing to 520 × 260 pixels.
export const youthMailArtwork = [
  {
    id: 'bodensee-indoor-girls-cup', title: 'Indoor Girls Cup',
    alt: 'Turniermotiv mit Juniorinnen beim Hallenfußball',
    file: 'public/images/events/bodensee-indoor-girls-cup-2027-motiv.jpg',
    crop: { left: 0, top: 0, width: 1200, height: 540 },
  },
  {
    id: 'torwartcamp', title: 'Torwarttage',
    alt: 'Kinder in gelben Trikots üben mit dem Trainerteam das Fangen vor dem Tor',
    file: 'public/images/events/torwarttage/2026/gruppe.webp',
    crop: { left: 0, top: 438, width: 1080, height: 540 },
  },
  {
    id: 'jako-fussballcamp', title: 'JAKO Fußballcamp',
    alt: 'Drei Kinder in blauen Trikots beim JAKO Fußballcamp',
    // Local copy of the public homepage panorama from jakoCamp.image.
    file: 'src/assets/events/jako-fussballcamp-2027.jpeg',
    crop: { left: 86, top: 0, width: 690, height: 345 },
  },
  {
    id: 'urmel-cup', title: 'Urmel Bambini Cup',
    alt: 'Ein Kind im grünen Trikot schießt beim Urmel Bambini Cup aufs Tor',
    file: 'public/images/events/urmel/2026/02-torschuss.webp',
    crop: { left: 276, top: 310, width: 1850, height: 925 },
  },
  {
    id: 'zeller-grundschulturnier', title: 'Zeller Grundschulturnier',
    alt: 'Ein Torschuss beim Zeller Grundschulturnier',
    file: 'public/images/events/grundschulturnier/2026/gst-2026-024.webp',
    crop: { left: 0, top: 88, width: 1800, height: 900 },
  },
  {
    id: 'skechers-fussballschule', title: 'SKECHERS Fußballschule',
    alt: 'Kinder in roten Trikots feiern mit ihren Pokalen bei der SKECHERS Fußballschule',
    file: 'public/images/events/skechers-fussballschule/2026/sieger_4.-zoom.jpg',
    crop: { left: 152, top: 111, width: 890, height: 445 },
  },
  {
    id: 'porsche-maedchencamp', title: 'Porsche Mädchencamp',
    alt: 'Spielerinnen wärmen sich in der Markolfhalle mit dem Ball auf',
    file: 'public/images/events/porsche-maedchenfussballcamp/2026/01-am-ball.webp',
    crop: { left: 116, top: 399, width: 1484, height: 742 },
  },
];

type MailCard = Pick<HomeTournament, 'id' | 'eventId' | 'isoDate' | 'endDate' | 'href' | 'soldOut'>;

export function youthMailFeed(cards: MailCard[], calendar?: CalendarEvent[], now = new Date()) {
  const events = upcomingYouthEvents(cards, calendar, now).flatMap(({ id, isoDate, endDate, href, soldOut }) => {
    const artwork = youthMailArtwork.find(item => item.id === id);
    if (!artwork) return [];
    return [{
      id, title: artwork.title, isoDate, endDate, href,
      image: `https://bsvnordstern.de/images/email/jugend/${id}.jpg`,
      alt: artwork.alt, soldOut: soldOut ?? false,
    }];
  });
  return { version: 1, events };
}
