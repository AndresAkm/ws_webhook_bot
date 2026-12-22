// Mindora business hours (America/Bogota):
// Monday-Friday 07:00-18:00, Saturday 08:00-13:00, Sunday closed.

const TIME_ZONE = 'America/Bogota';

const WEEKDAY_INDEX = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6
};

const SCHEDULE = {
  1: { open: 7 * 60, close: 18 * 60 },
  2: { open: 7 * 60, close: 18 * 60 },
  3: { open: 7 * 60, close: 18 * 60 },
  4: { open: 7 * 60, close: 18 * 60 },
  5: { open: 7 * 60, close: 18 * 60 },
  6: { open: 8 * 60, close: 13 * 60 }
};

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

/**
 * Returns the current Bogota weekday and minutes since midnight.
 */
export function getBogotaClock(date = new Date()) {
  const parts = formatter.formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;

  const weekday = WEEKDAY_INDEX[get('weekday')];
  const hour = Number(get('hour'));
  const minute = Number(get('minute'));

  return { weekday, hour, minute, minutesOfDay: hour * 60 + minute };
}

/**
 * @returns {boolean} true when Mindora is currently within business hours.
 */
export function isWithinBusinessHours(date = new Date()) {
  const { weekday, minutesOfDay } = getBogotaClock(date);
  const day = SCHEDULE[weekday];

  if (!day) return false;

  return minutesOfDay >= day.open && minutesOfDay < day.close;
}

/**
 * Human readable schedule for fallback messages.
 */
export const BUSINESS_HOURS_LABEL =
  'Lunes a viernes de 7:00 a.m. a 6:00 p.m. y sábados de 8:00 a.m. a 1:00 p.m. (hora Colombia)';
