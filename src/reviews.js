// Customer reviews. Only someone with the reference of a completed order can write one (one per
// order), and the owner approves it on /admin/reviews before it shows on /reviews.html.
import { cleanText, isBlankText, withoutIgnorable } from './cakes.js';

export const REVIEW_LIMITS = { nameMax: 60, commentMin: 10, commentMax: 600 };
export const REVIEW_STATUSES = ['pending', 'approved', 'hidden'];

const L = REVIEW_LIMITS;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const str = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Checks a review form. `ref` may be the bare reference or the whole confirmation/track link
 * (the first UUID in it is used, like on /track.html).
 * Returns { errors } (field -> message) or { review: { ref, name, rating, comment } }.
 */
export function validateReview(input) {
  const body = input && typeof input === 'object' ? input : {};
  const errors = {};

  const ref = str(body.ref).match(UUID_RE)?.[0].toLowerCase() ?? '';
  if (!ref) errors.ref = 'Please enter the order reference from your confirmation page.';

  // Invisible characters are handled like cake names, so a blank-looking name or comment can't get through.
  const name = cleanText(body.name);
  if (isBlankText(name)) errors.name = 'Please enter the name to show with your review.';
  else if (name.length > L.nameMax) errors.name = `Name can be at most ${L.nameMax} characters.`;

  // Only whole numbers 1–5, as a number or a numeric string (the form sends strings).
  const raw = body.rating;
  const rating = typeof raw === 'number' || (typeof raw === 'string' && /^\s*\d+\s*$/.test(raw)) ? Number(raw) : NaN;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Please choose a rating from 1 to 5 stars.';

  const comment = cleanText(body.comment);
  if (withoutIgnorable(comment).trim().length < L.commentMin) errors.comment = `Please write at least ${L.commentMin} characters.`;
  else if (comment.length > L.commentMax) errors.comment = `Reviews can be at most ${L.commentMax} characters.`;

  if (Object.keys(errors).length) return { errors };
  return { review: { ref, name, rating, comment } };
}
