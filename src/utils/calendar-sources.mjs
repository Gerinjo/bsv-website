export const CLUB_CALENDAR_URL = 'https://calendar.google.com/calendar/ical/bsvnordsternradolfzell%40gmail.com/public/basic.ics';
export const YOUTH_EVENTS_CALENDAR_URL = 'https://calendar.google.com/calendar/ical/44441b5aa88fb2f94d035df62770eda875140e0568d7d02c04ee14d7fa877520%40group.calendar.google.com/public/basic.ics';
export const MATCHDAYS_CALENDAR_URL = 'https://calendar.google.com/calendar/ical/3382a8f2d9d3c03e152720ab576ec1dd6dcc012a5172ed769f63d5c28f20e6bb%40group.calendar.google.com/public/basic.ics';
export const SUPPORTERS_CALENDAR_URL = 'https://calendar.google.com/calendar/ical/81806fb21f7241872d6575884c888dec487607eaf7da29932c56f0aaae44a4c9%40group.calendar.google.com/public/basic.ics';

export const CALENDAR_SOURCES = [
  {
    id: 'meetings',
    label: 'Meetings',
    shortLabel: 'Meetings',
    url: CLUB_CALENDAR_URL,
    color: '#164f32',
    softColor: '#f4d638',
  },
  {
    id: 'youth-events',
    label: 'Jugendevents',
    shortLabel: 'Jugendevents',
    url: YOUTH_EVENTS_CALENDAR_URL,
    color: '#8e3e78',
    softColor: '#f3d8eb',
  },
  {
    id: 'spieltage',
    label: 'Spieltage',
    shortLabel: 'Spieltage',
    url: MATCHDAYS_CALENDAR_URL,
    color: '#956315',
    softColor: '#fbe983',
  },
  {
    id: 'foerderverein',
    label: 'Förderverein',
    shortLabel: 'Förderverein',
    url: SUPPORTERS_CALENDAR_URL,
    color: '#235e91',
    softColor: '#dcebf7',
  },
];

