// Strict validators for the "Datos Personales" WhatsApp form.

const bogotaDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

function getTodayInBogota(date = new Date()) {
  const parts = bogotaDateFormatter.formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;

  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day'))
  };
}

/**
 * At least 2 words, letters/spaces/accents only, 4-80 characters.
 */
export function isValidFullName(text) {
  if (typeof text !== 'string') return false;

  const value = text.normalize('NFC').replace(/\s+/g, ' ').trim();

  if (value.length < 4 || value.length > 80) return false;
  if (!/^[\p{L}\s]+$/u.test(value)) return false;

  return value.split(' ').filter(Boolean).length >= 2;
}

/**
 * 6-10 digits for cédula / CE; 5-15 alphanumeric characters for passport.
 */
export function isValidDocumentNumber(text, tipoDoc) {
  if (typeof text !== 'string') return false;

  const value = text.trim();
  const isPassport = /pasaporte/i.test(String(tipoDoc ?? ''));

  if (isPassport) {
    return /^[A-Za-z0-9]{5,15}$/.test(value);
  }

  return /^\d{6,10}$/.test(value);
}

function parseBirthDate(text) {
  if (typeof text !== 'string') return null;

  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  const isRealDate =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;

  if (!isRealDate) return null;

  const today = getTodayInBogota();
  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);

  if (date.getTime() > todayUtc) return null;

  let age = today.year - year;
  if (today.month < month || (today.month === month && today.day < day)) {
    age -= 1;
  }

  return { age };
}

/**
 * DD/MM/YYYY, real calendar date, not in the future, age between 1 and 120.
 */
export function isValidBirthDate(text) {
  const parsed = parseBirthDate(text);
  if (!parsed) return false;
  return parsed.age >= 1 && parsed.age <= 120;
}

/**
 * DD/MM/YYYY, real calendar date, age between 18 and 120.
 */
export function isAdultBirthDate(text) {
  const parsed = parseBirthDate(text);
  if (!parsed) return false;
  return parsed.age >= 18 && parsed.age <= 120;
}

/**
 * International phone: 10-15 digits, optional leading "+". Spaces, dots,
 * hyphens and parentheses are ignored.
 */
export function isValidPhone(text) {
  if (typeof text !== 'string') return false;

  const value = text.replace(/[\s().-]/g, '');
  return /^\+?\d{10,15}$/.test(value);
}

/**
 * Standard email format.
 */
export function isValidEmail(text) {
  if (typeof text !== 'string') return false;

  const value = text.trim();
  if (value.length === 0 || value.length > 254) return false;

  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value);
}
