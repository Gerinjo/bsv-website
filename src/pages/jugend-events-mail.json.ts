import { homeTournaments } from '../data/homeTournaments';
import { youthMailFeed } from '../data/youthMailEvents';
import { loadClubCalendarCached } from '../utils/calendar';

export async function GET() {
  const calendar = await loadClubCalendarCached();
  return Response.json(youthMailFeed(homeTournaments, calendar.available ? calendar.events : undefined));
}
