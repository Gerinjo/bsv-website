import { SUITE_EVENTS_URL, suiteCalendarEvents } from './suite-events.mjs';
import { CALENDAR_SOURCES } from './calendar-sources.mjs';
import { sanitizeCalendarHtml } from './calendar-html.mjs';
import { germanDateFormat } from './dates.mjs';

const berlinDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
const monthKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit' });
const monthHeading = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const typeLabels = { meeting: 'Versammlung / Sitzung', tournament: 'Turnier', matchday: 'Spieltag', flea_market: 'Flohmarkt', camp: 'Camp / Training', celebration: 'Vereinsfest', other: 'Veranstaltung' };
const isYouth = event => ['youth-events', 'spieltage'].includes(event.source.id);

export async function fetchSuiteCalendar({ fetcher = fetch, now = new Date() } = {}) {
  const response = await fetcher(SUITE_EVENTS_URL, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Vereinstermine nicht erreichbar.');
  const today = berlinDay.format(now);
  return suiteCalendarEvents(await response.json(), CALENDAR_SOURCES).filter(event => event.endDate >= today);
}

function cloneTemplate(root, name) {
  return root.querySelector(`template[data-calendar-${name}-template]`).content.firstElementChild.cloneNode(true);
}
function text(root, selector, value) { root.querySelector(selector).textContent = value; }
function dateLabel(event) {
  return germanDateFormat.format(event.start) + (event.endDate && event.date !== event.endDate ? ` – ${germanDateFormat.format(new Date(event.endDate + 'T12:00:00Z'))}` : '');
}
function timeLabel(event) { return `${timeFormat.format(event.start)} – ${timeFormat.format(event.end)} Uhr`; }
function sourceColors(element, event) {
  element.style.setProperty('--source-color', event.source.color);
  element.style.setProperty('--source-soft', event.source.softColor);
  element.dataset.calendarSource = event.source.id;
}

function eventCard(root, event) {
  const card = cloneTemplate(root, 'event');
  sourceColors(card, event);
  const time = card.querySelector(':scope > time');
  time.dateTime = event.start.toISOString();
  time.querySelector('b').firstChild.textContent = germanDateFormat.format(event.start);
  const end = card.querySelector('[data-event-end-date]');
  end.hidden = !event.endDate || event.date === event.endDate;
  end.textContent = event.endDate ? `– ${germanDateFormat.format(new Date(event.endDate + 'T12:00:00Z'))}` : '';
  text(card, '.event-source', event.eventType === 'flea_market' ? 'Flohmarkt' : event.source.label);
  text(card, '.event-meta', `${event.allDay ? 'Ganztägig' : timeLabel(event)} · ${germanDateFormat.format(event.start)}`);
  text(card, '.event-title-button', event.title);
  const location = card.querySelector('.location');
  location.hidden = !event.location;
  location.textContent = `⌖ ${event.location}`;
  card.querySelectorAll('[data-calendar-details]').forEach(button => {
    button.dataset.calendarDetails = event.id;
    button.setAttribute('aria-controls', 'event-' + event.id);
  });
  const dialog = card.querySelector('.calendar-event-dialog');
  dialog.id = 'event-' + event.id;
  dialog.setAttribute('aria-labelledby', 'event-title-' + event.id);
  dialog.querySelector('h2').id = 'event-title-' + event.id;
  text(dialog, 'h2', event.title);
  text(dialog, '[data-event-type]', typeLabels[event.eventType] || event.source.label);
  const image = dialog.querySelector('img');
  image.hidden = !event.imageUrl;
  if (event.imageUrl) image.src = event.imageUrl;
  else image.removeAttribute('src');
  image.alt = event.imageAlt || event.title;
  text(dialog, '[data-event-date]', dateLabel(event));
  text(dialog, '[data-event-time]', event.allDay ? 'Uhrzeit noch nicht angegeben' : timeLabel(event));
  dialog.querySelector('[data-event-location]').hidden = !event.location;
  text(dialog, '[data-event-location] dd', event.location);
  text(dialog, '[data-event-registration]', event.registrationRequired === false ? 'Keine Anmeldung erforderlich' : event.registrationRequired === true ? 'Anmeldung erforderlich' : 'Noch nicht angegeben');
  text(dialog, '[data-event-fee]', event.feeText || 'Noch nicht angegeben');
  const description = dialog.querySelector('.event-dialog-description');
  description.hidden = !event.description;
  description.innerHTML = sanitizeCalendarHtml(event.description);
  const signup = dialog.querySelector('.event-register');
  signup.hidden = event.registrationRequired === false || !event.registrationUrl;
  if (event.registrationUrl) signup.href = event.registrationUrl;
  else signup.removeAttribute('href');
  dialog.querySelector('[data-event-calendar-link]').href = event.googleUrl;
  return card;
}

const renderKeys = new WeakMap();
function updateOverview(root, allEvents) {
  // Preserve an open dialog while its visitor is reading. Refresh on close.
  if (root.querySelector('.calendar-event-dialog[open]')) return;
  const events = root.dataset.calendarYouth === 'true' ? allEvents.filter(isYouth) : allEvents;
  const key = JSON.stringify(events);
  if (renderKeys.get(root) === key) return;
  const focusedButton = root.contains(document.activeElement) ? document.activeElement : null;
  const focusedEvent = focusedButton?.dataset.calendarDetails;
  const groups = new Map();
  for (const event of events) {
    const key = monthKey.format(event.start);
    if (!groups.has(key)) {
      const group = cloneTemplate(root, 'month');
      text(group, 'h2', monthHeading.format(event.start));
      groups.set(key, group);
    }
    groups.get(key).querySelector('.event-list').append(eventCard(root, event));
  }
  root.querySelector('[data-calendar-groups]').replaceChildren(...(groups.size ? groups.values() : [cloneTemplate(root, 'empty')]));
  text(root, '[data-calendar-total]', String(events.length));
  root.querySelectorAll('[data-calendar-filter-button]').forEach(button => {
    const source = button.dataset.calendarFilterButton;
    text(button, 'b', String(source === 'all' ? events.length : events.filter(event => event.source.id === source).length));
  });
  renderKeys.set(root, key);
  root.dispatchEvent(new CustomEvent('bsv:calendar-updated', { bubbles: true }));
  if (focusedEvent) {
    const replacement = [...root.querySelectorAll('[data-calendar-details]')].find(button => button.dataset.calendarDetails === focusedEvent && button.className === focusedButton.className);
    (replacement || root.querySelector('[data-calendar-filter-button][aria-pressed="true"]'))?.focus({ preventScroll: true });
  }
}

function updateHome(root, events) {
  const container = root.querySelector('[data-calendar-home-events]');
  const key = JSON.stringify(events.slice(0, 4));
  if (renderKeys.get(root) === key) return;
  const grid = cloneTemplate(root, 'grid');
  for (const event of events.slice(0, 4)) {
    const card = cloneTemplate(root, 'event');
    sourceColors(card, event);
    card.href = root.dataset.calendarBase + '?termin=' + encodeURIComponent(event.id);
    text(card, '.date-meta span', typeLabels[event.eventType] || 'Termin');
    text(card, 'time', germanDateFormat.format(event.start));
    card.querySelector('time').dateTime = event.start.toISOString();
    text(card, 'strong', event.title);
    grid.append(card);
  }
  if (events.length) container.replaceChildren(grid);
  else container.replaceChildren(cloneTemplate(root, 'empty'));
  renderKeys.set(root, key);
}

function updateYouthMenu(root, events) {
  const event = events.find(isYouth);
  const card = root.querySelector('.youth-menu-event-card');
  card.hidden = !event;
  root.querySelector('[data-calendar-menu-empty]').hidden = Boolean(event);
  if (!event) return;
  text(card, 'time', `${germanDateFormat.format(event.start)}${event.allDay ? '' : ` · ${timeFormat.format(event.start)} Uhr`}`);
  card.querySelector('time').dateTime = event.start.toISOString();
  text(card, 'strong', event.title);
}

function openEvent(id) {
  const dialog = id && document.getElementById('event-' + id);
  if (dialog instanceof HTMLDialogElement && !dialog.open) dialog.showModal();
  return Boolean(dialog);
}

let pending;
export function refreshClubCalendars() {
  if (pending) return pending;
  const roots = [...document.querySelectorAll('[data-calendar-live]')];
  if (!roots.length) return Promise.resolve();
  pending = (async () => {
    try {
      const events = await fetchSuiteCalendar();
      for (const root of roots) {
        if (!root.isConnected) continue;
        if (root.dataset.calendarLive === 'overview') updateOverview(root, events);
        else if (root.dataset.calendarLive === 'home') updateHome(root, events);
        else updateYouthMenu(root, events);
        root.dataset.calendarSource = 'suite';
        const warning = root.querySelector('[data-calendar-warning]');
        if (warning) warning.hidden = true;
      }
    } catch {
      for (const root of roots) {
        const warning = root.querySelector('[data-calendar-warning]');
        if (warning) warning.hidden = false;
      }
    } finally {
      const overview = document.querySelector('[data-calendar-live="overview"]');
      if (overview && !overview.dataset.calendarDeepLinkHandled && openEvent(new URL(location.href).searchParams.get('termin'))) overview.dataset.calendarDeepLinkHandled = 'true';
    }
  })().finally(() => { pending = undefined; });
  return pending;
}

let started = false;
export function startLiveClubCalendar() {
  if (started) return;
  started = true;
  void refreshClubCalendars();
  document.addEventListener('astro:page-load', () => void refreshClubCalendars());
  window.addEventListener('pageshow', event => { if (event.persisted) void refreshClubCalendars(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshClubCalendars(); });
  window.setInterval(() => { if (!document.hidden) void refreshClubCalendars(); }, 60000);
  document.addEventListener('click', event => {
    const trigger = event.target instanceof Element ? event.target.closest('[data-calendar-details]') : null;
    if (trigger) openEvent(trigger.dataset.calendarDetails);
    const dialog = event.target;
    if (!(dialog instanceof HTMLDialogElement) || !dialog.matches('.calendar-event-dialog')) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  document.addEventListener('close', event => {
    if (event.target instanceof HTMLDialogElement && event.target.matches('.calendar-event-dialog')) void refreshClubCalendars();
  }, true);
}
