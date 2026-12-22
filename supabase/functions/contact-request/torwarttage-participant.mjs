import { berlinToday, formatGermanDate, isValidIsoDate } from '../_shared/form-dates.mjs';

// The same validation runs in the browser, before allocation and before building either subject.
/** @param {{ childName: unknown, birthDate: unknown, message?: string }} data */
export function prepareKeeperParticipant({ childName, birthDate, message }, now = new Date()) {
  const submittedLine = message?.split(/\r?\n/, 5)[3];
  // Already published forms only sent the year in the fourth line. Never guess a day or month.
  const legacy = childName === undefined && birthDate === undefined
    ? /^Kind: (.+) · Jahrgang (\d{4})$/.exec(submittedLine ?? '')
    : null;
  const raw = legacy ? legacy[1] : childName;
  // Permit Unicode names and initials, but never header separators, URLs or invisible controls.
  if (typeof raw !== 'string' || raw.length > 100 || !/^[\p{L}\p{M} ’ʼ'‐‑.\-]+$/u.test(raw) || /\.(?! |$)/u.test(raw)) {
    return { error: 'Bitte prüft den Vor- und Nachnamen des Kindes.' };
  }
  const name = raw.normalize('NFC').trim().replace(/ +/g, ' ');
  if (name.length < 3 || !/^\p{L}/u.test(name)) {
    return { error: 'Bitte prüft den Vor- und Nachnamen des Kindes.' };
  }

  const today = berlinToday(now);
  if (legacy) {
    const year = legacy[2];
    if (year < '2000' || year > today.slice(0, 4)) return { error: 'Bitte prüft den Jahrgang des Kindes.' };
    return { subject: `${name} (Jahrgang ${year})` };
  }
  if (!isValidIsoDate(birthDate) || birthDate < '2000-01-01' || birthDate > today) {
    return { error: 'Bitte gebt ein gültiges Geburtsdatum des Kindes als TT.MM.JJJJ ein.' };
  }
  const date = formatGermanDate(birthDate);
  const line = `Kind: ${name} · Geburtsdatum ${date}`;
  if (message !== undefined && submittedLine !== line) {
    return { error: 'Bitte prüft den Namen und das Geburtsdatum des Kindes.' };
  }
  return { childName: name, birthDate, line, subject: `${name} (${date})` };
}
