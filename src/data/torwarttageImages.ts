import gruppe from '../../public/images/events/torwarttage/2026/gruppe.webp';
import aufwaermen from '../../public/images/events/torwarttage/2026/aufwaermen.webp';
import stellungsspiel from '../../public/images/events/torwarttage/2026/stellungsspiel.webp';
import ballkontrolle from '../../public/images/events/torwarttage/2026/ballkontrolle.webp';
import pause from '../../public/images/events/torwarttage/2026/pause.webp';
import handschuhe from '../../public/images/events/torwarttage/2026/handschuhe.webp';
import { goalkeeperCamp } from './camps';
import type { EventGallery } from './eventGallery';

export const torwarttageGallery: EventGallery = {
  label: 'Fotos vom Oster-Torwartcamp 2026',
  note: 'Oster-Torwartcamp 2026 · BSV Nordstern Radolfzell',
  images: [
    { src: gruppe, title: 'Den Ball sicher fangen', alt: goalkeeperCamp.imageAlt },
    { src: aufwaermen, title: 'Gemeinsam aufwärmen', alt: 'Die Kinder beugen sich mit dem Ball nach vorn, während die Trainer die Übung begleiten.' },
    { src: stellungsspiel, title: 'Am Pfosten mit dem Trainer', alt: 'Drei Kinder mit Torwarthandschuhen hören ihrem Trainer am Torpfosten zu.' },
    { src: ballkontrolle, title: 'Den Ball am Boden aufnehmen', alt: 'Zwischen roten Hütchen greifen die Kinder mit beiden Händen zum Ball.' },
    { src: pause, title: 'Stärkung in der Pause', alt: 'Eine Schale mit geschnittenem Obst und Gemüse für die Trainingspause.', fit: 'contain' },
    { src: handschuhe, title: 'Die Handschuhe trocknen', alt: 'Bunte Torwarthandschuhe liegen paarweise auf einem Wäscheständer.', fit: 'contain' },
  ],
};
