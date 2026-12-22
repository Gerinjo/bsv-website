// The homepage publishes this selection with its daily calendar build.
// Only a public GET is needed. No recipient data goes into the request or links.
const site = 'https://bsvnordstern.de';
const feed = site + '/jugend-events-mail.json';
const overview = site + '/erlebnis/';
const newsletter = site + '/newsletter/#newsletter';
const supporter = site + '/foerderverein/';
const escape = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
})[c]);
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function createYouthEventLoader({ fetcher = fetch, clock = Date.now } = {}) {
  let cached, stamp, pending;
  async function refresh() {
    try {
      const response = await fetcher(feed, {
        headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(2000),
      });
      const result = response.ok && await response.json();
      if (result?.version === 1 && Array.isArray(result.events)) {
        cached = result.events;
        stamp = clock();
        return cached;
      }
    } catch { /* An optional promotion must never prevent a confirmation. */ }
    return cached && clock() - stamp < 86400000 ? cached : [];
  }
  return async () => {
    if (cached && clock() - stamp < 900000) return cached;
    return pending ??= refresh().finally(() => { pending = null; });
  };
}
const loadEvents = createYouthEventLoader();

function dateLabel(start, end) {
  const format = (iso, year = true) => new Date(iso).toLocaleDateString('de-DE', {
    day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC',
  });
  if (start === end) return format(end);
  if (start.slice(0, 7) === end.slice(0, 7)) return Number(start.slice(8)) + '.–' + format(end);
  return format(start, start.slice(0, 4) !== end.slice(0, 4)) + ' – ' + format(end);
}

export function youthHighlights(events, currentEventUrl = '', now = new Date()) {
  const today = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  let current = '';
  try { current = new URL(currentEventUrl || '/', site).pathname.replace(/\/+$/, ''); }
  catch { return []; }
  const selected = new Map();
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || event.soldOut || !day(event.isoDate) || !day(event.endDate)
      || event.endDate < today || event.endDate < event.isoDate) continue;
    if (typeof event.id !== 'string' || !/^[a-z0-9-]+$/.test(event.id)
      || typeof event.href !== 'string' || !/^\/erlebnis\/[a-z0-9-]+\/?$/.test(event.href)
      || typeof event.title !== 'string' || !event.title.trim() || event.title.length > 80
      || event.image !== site + '/images/email/jugend/' + event.id + '.jpg') continue;
    const path = event.href.replace(/\/$/, '');
    // The municipal school tournament has its own invitation process.
    if (path === current || path === '/erlebnis/buergerstiftung-grundschulturnier'
      || event.id === 'zeller-grundschulturnier' || selected.has(path)) continue;
    selected.set(path, {
      title: event.title.trim(), url: site + path + '/', image: event.image,
      alt: typeof event.alt === 'string' ? event.alt.slice(0, 160) : event.title,
      start: event.isoDate, end: event.endDate, date: dateLabel(event.isoDate, event.endDate),
    });
  }
  return [...selected.values()].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)).slice(0, 3);
}

export const YOUTH_PROMOTION_CSS = `@media only screen and (max-width:620px){
  .youth-promos{padding:22px 16px!important}
  .youth-banner,.youth-info,.youth-gap{display:block!important;box-sizing:border-box!important;width:100%!important}
  .youth-gap{height:10px!important;line-height:10px!important}
  .youth-banner-link{display:table!important;width:100%!important;table-layout:fixed!important}
  .youth-photo,.youth-copy{display:table-cell!important;vertical-align:middle!important}
  .youth-photo{width:37%!important;padding:7px 0 7px 7px!important}
  .youth-photo img{border-radius:8px!important}
  .youth-copy{padding:10px 12px!important}
  .youth-title{font-size:17px!important}
  .youth-date{font-size:12px!important}
  .youth-info{padding:16px!important}
  .youth-heading{font-size:21px!important}
}`;

const gap = '<td class="youth-gap" width="12" style="width:12px;font-size:0;line-height:0;">&nbsp;</td>';
const row = cells => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;table-layout:fixed;"><tr>${cells.join(gap)}</tr></table>`;
const linkStyle = 'color:#164f32;font-weight:bold;text-decoration:underline;font-size:14px;line-height:20px;';
function eventCard(event, count) {
  // The last remaining event should stay compact even on a wide screen.
  const single = count === 1;
  const imageWidth = single ? 224 : Math.floor((632 - (count - 1) * 12) / count);
  const layout = single ? 'display:table;width:100%;table-layout:fixed;' : 'display:block;';
  const photo = single ? 'display:table-cell;width:36%;padding:8px;vertical-align:middle;' : 'display:block;';
  const copy = single ? 'display:table-cell;vertical-align:middle;' : 'display:block;';
  return `<td class="youth-banner" valign="top" bgcolor="#164f32" style="background-color:#164f32;border-radius:10px;overflow-wrap:anywhere;">
    <a class="youth-banner-link" href="${event.url}" style="${layout}text-decoration:none;color:#ffffff;">
      <span class="youth-photo" style="${photo}"><img src="${event.image}" alt="${escape(event.alt)}" width="${imageWidth}" style="display:block;border:0;border-radius:${single ? '8px' : '10px 10px 0 0'};width:100%;height:auto;"></span>
      <span class="youth-copy" style="${copy}padding:14px;">
        <span class="youth-date" style="display:block;font-size:13px;font-weight:bold;line-height:18px;color:#d7e5dc;">${escape(event.date)}</span>
        <span class="youth-title" style="display:block;margin-top:5px;font-size:19px;line-height:1.2;font-weight:bold;text-wrap:balance;color:#ffffff;">${escape(event.title)}&nbsp;↗</span>
      </span>
    </a>
  </td>`;
}

function infoCard({ title, copy, action, url }) {
  return `<td class="youth-info" valign="top" bgcolor="#f3f6f3" style="background-color:#f3f6f3;border-radius:10px;padding:18px;overflow-wrap:anywhere;">
    <h3 style="margin:0 0 6px;font-size:19px;line-height:1.3;color:#164f32;">${title}</h3>
    <p style="margin:0 0 12px;font-size:15px;line-height:1.45;color:#17251b;">${copy}</p>
    <a href="${url}" style="${linkStyle}">${action} →</a>
  </td>`;
}

export function buildYouthPromotions({ events = [], currentEventUrl, now, newsletterRequested = false, supporterRequested = false } = {}) {
  const cards = youthHighlights(events, currentEventUrl, now);
  const links = [
    {
      title: 'Nordstern Post', url: newsletter,
      copy: 'Im Newsletter erfahrt ihr, was in den Teams los ist und wann die nächsten Camps starten.',
      action: newsletterRequested ? 'Zum Newsletter' : 'Newsletter abonnieren',
    },
    {
      title: 'Förderverein', url: supporter,
      copy: 'Mit eurer Hilfe finanzieren wir neue Bälle, Tore und Teamaktionen für unsere Jugend.',
      action: supporterRequested ? 'Zum Förderverein' : 'So könnt ihr helfen',
    },
  ];
  const headline = cards.length ? 'Camps &amp; Turniere' : 'Beim BSV dabei sein';
  const html = `<tr data-bsv-youth-promotions="1"><td class="youth-promos" style="background:#ffffff;padding:26px 24px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="padding:0 0 16px;"><h2 class="youth-heading" style="margin:0;font-size:24px;line-height:1.25;color:#164f32;">${headline}</h2></td>
      <td align="right" style="padding:0 0 16px 8px;white-space:nowrap;"><a href="${overview}" style="${linkStyle}">Alle Events →</a></td>
    </tr></table>
    ${cards.length ? row(cards.map(card => eventCard(card, cards.length))) + '<div style="height:12px;line-height:12px;font-size:0;">&nbsp;</div>' : ''}
    ${row(links.map(infoCard))}
  </td></tr>`;
  const text = '\n\n' + [
    cards.length ? 'CAMPS & TURNIERE' : 'BEIM BSV DABEI SEIN',
    ...cards.map(card => card.title + ' · ' + card.date + '\n' + card.url),
    'Alle Events → ' + overview,
    ...links.map(link => [link.title, link.copy, link.action + ' → ' + link.url].join('\n')),
  ].join('\n\n');
  return { html, text };
}

export async function loadYouthPromotions(options = {}) {
  return buildYouthPromotions({ ...options, events: await loadEvents() });
}
