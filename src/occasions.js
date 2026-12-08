import { OCCASIONS, SPECIAL_WINDOW_DAYS, MIN_LEAD_DAYS, MAX_LEAD_DAYS, LOCALE } from './config.js';

// Dates are 'YYYY-MM-DD' strings in the shop's local calendar, like everywhere else.
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function plusDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function findOccasion(key) {
  return OCCASIONS.find((o) => o.key === key);
}

/** The occasion's date in a given year: a fixed day, or the nth weekday of the month. */
export function occurrenceInYear(occasion, year) {
  if (occasion.day) return ymd(year, occasion.month, occasion.day);
  const firstWeekday = new Date(Date.UTC(year, occasion.month - 1, 1)).getUTCDay();
  const day = 1 + ((occasion.weekday - firstWeekday + 7) % 7) + (occasion.nth - 1) * 7;
  return ymd(year, occasion.month, day);
}

/** The first date of the occasion on or after dateStr. */
export function occurrenceOnOrAfter(occasion, dateStr) {
  const year = Number(dateStr.slice(0, 4));
  const thisYear = occurrenceInYear(occasion, year);
  return thisYear >= dateStr ? thisYear : occurrenceInYear(occasion, year + 1);
}

// "18 December", for messages.
const dayMonth = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', timeZone: 'UTC' });
};

/**
 * Every occasion with its next date that can still be ordered for, soonest first:
 * { key, name, emoji, blurb, date, from (first day its cakes can be ordered for),
 *   orderable (date is within the order window), ordersOpen (day it becomes orderable) }.
 */
export function upcomingOccasions(today) {
  const earliest = plusDays(today, MIN_LEAD_DAYS);
  const latest = plusDays(today, MAX_LEAD_DAYS);
  return OCCASIONS.map((o) => {
    const date = occurrenceOnOrAfter(o, earliest);
    return {
      key: o.key,
      name: o.name,
      emoji: o.emoji,
      blurb: o.blurb,
      date,
      from: plusDays(date, -SPECIAL_WINDOW_DAYS),
      orderable: date <= latest,
      ordersOpen: plusDays(date, -MAX_LEAD_DAYS),
    };
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * A special cake can only be ordered for its occasion or the SPECIAL_WINDOW_DAYS before it, and
 * only once the occasion day itself is within MAX_LEAD_DAYS of today (when /specials.html opens it).
 * Returns an error message, or null when neededOn is fine. Unknown occasions are not limited.
 */
export function specialDateError(occasionKey, neededOn, today) {
  const occasion = findOccasion(occasionKey);
  if (!occasion) return null;
  const date = occurrenceOnOrAfter(occasion, neededOn);
  if (plusDays(neededOn, SPECIAL_WINDOW_DAYS) < date) {
    return `${occasion.name} cakes are for ${dayMonth(plusDays(date, -SPECIAL_WINDOW_DAYS))} to ${dayMonth(date)}.`;
  }
  if (today && date > plusDays(today, MAX_LEAD_DAYS)) {
    return `${occasion.name} orders open on ${dayMonth(plusDays(date, -MAX_LEAD_DAYS))}.`;
  }
  return null;
}
