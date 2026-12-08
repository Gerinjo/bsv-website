// Shared with the Club Suite: src/brand-themes.mjs. Keep motif definitions in sync.
// Seasonal photographic artwork follows the Club Suite theme selection.
export const BSV_THEMES = [
  {key:'football',label:'Fußball',description:'Unser Standard · das ganze Jahr'},
  {key:'winter',label:'Winter',description:'Schneemann in Grün-Weiß · Fußball im Schnee'},
  {key:'christmas',label:'Weihnachten',description:'Weihnachtsbaum mit Krippe & Geschenken'},
  {key:'easter',label:'Ostern',description:'Osterhase mit Ostereiern & Glocken'},
  {key:'summer',label:'Sommerferien',description:'Surferboy · Sommer am See'},
  {key:'girls_day',label:'Girls’ Day',description:'Jubelnde Mädchen · gemeinsam im Team'},
];
export function suiteBrandTheme(value = 'football') {
  if (!BSV_THEMES.some(theme => theme.key === value)) throw new Error('Bitte ein gültiges BSV-Theme auswählen.');
  return value;
}
export function brandThemeArtwork(key = 'football') {
  suiteBrandTheme(key);
  const alt = {
    football: 'KI-generierter Fußballer in grünem Trikot beim Schuss',
    winter: 'KI-generierter Schneemann mit grün-weißem Schal und Fußball im Schnee',
    christmas: 'KI-generierter Weihnachtsbaum mit Lichterkette, Krippe und Geschenken',
    easter: 'KI-generierter Osterhase mit vielen dekorierten Ostereiern, Nest und goldenen Glocken',
    summer: 'KI-generierter Surfer in grüner Badehose mit Surfbrett',
    girls_day: 'KI-generierte jubelnde junge Fußballerinnen in grün-weißen Trikots',
  }[key];
  const version = {winter: 1, christmas: 3, easter: 3}[key] ?? 2;
  const height = ['winter', 'christmas', 'easter', 'girls_day'].includes(key) ? 1024 : 1536;
  return {src: `/images/brand-themes/${key}-v${version}.webp`, alt, width: 1024, height};
}
