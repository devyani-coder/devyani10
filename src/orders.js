import {
  SIZES,
  CUPCAKE_SIZES,
  DELIVERY_FEE_CENTS,
  MIN_LEAD_DAYS,
  MAX_LEAD_DAYS,
  MAX_MESSAGE_LENGTH,
} from './config.js';
import { specialDateError } from './occasions.js';
import { validateDesign } from './design.js';

const str = (v) => (typeof v === 'string' ? v.trim() : '');

/** Today's date in local time as YYYY-MM-DD. */
export function localDate(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Adds whole days to a YYYY-MM-DD string. */
export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

function isRealDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Sizes a cake can be ordered in: boxes for cupcakes, cake sizes for everything else. */
export function sizesFor(cake) {
  return cake?.category === 'cupcake' ? CUPCAKE_SIZES : SIZES;
}

export function priceCents({ basePriceCents, size, fulfilment, category = 'cake', designExtraCents = 0 }) {
  return basePriceCents + sizesFor({ category })[size].extraCents + designExtraCents
    + (fulfilment === 'delivery' ? DELIVERY_FEE_CENTS : 0);
}

/**
 * Checks an order submitted by a customer.
 * `findCake(id)` returns { id, base_price_cents, available, occasion, category } or undefined.
 * Cupcakes are ordered by the box (CUPCAKE_SIZES) and have no message; "Design your own cake"
 * (category 'custom') needs `design` choices (see src/design.js), which add to the price.
 * Returns { errors } (field -> message) or { order } ready to save.
 */
export function validateOrder(input, { findCake, today }) {
  const body = input && typeof input === 'object' ? input : {};
  const errors = {};

  // Only numbers and numeric strings are ids: Number(true) is 1 and Number([3]) is 3.
  const rawCakeId = body.cakeId;
  const cakeId = typeof rawCakeId === 'number' || typeof rawCakeId === 'string' ? Number(rawCakeId) : NaN;
  const cake = Number.isInteger(cakeId) ? findCake(cakeId) : undefined;
  if (!cake || !cake.available) errors.cakeId = 'Please choose a cake from the menu.';

  const size = str(body.size);
  if (!Object.hasOwn(sizesFor(cake), size)) {
    errors.size = cake?.category === 'cupcake' ? 'Please choose a box size.' : 'Please choose a size.';
  }

  // Only "Design your own cake" takes design choices; anything sent for other cakes is ignored.
  let design = null;
  if (cake?.available && cake.category === 'custom') {
    const result = validateDesign(body.design);
    if (result.errors) Object.assign(errors, result.errors);
    else design = result.design;
  }

  // Cupcakes have no message on top.
  const message = cake?.category === 'cupcake' ? '' : str(body.message);
  if (message.length > MAX_MESSAGE_LENGTH) {
    errors.message = `Cake message can be at most ${MAX_MESSAGE_LENGTH} characters.`;
  }

  const neededOn = str(body.neededOn);
  const earliest = addDays(today, MIN_LEAD_DAYS);
  const latest = addDays(today, MAX_LEAD_DAYS);
  if (!isRealDate(neededOn)) {
    errors.neededOn = 'Please choose a date.';
  } else if (neededOn < earliest) {
    errors.neededOn = `We need at least ${MIN_LEAD_DAYS} days' notice. The earliest date is ${earliest}.`;
  } else if (neededOn > latest) {
    errors.neededOn = `Orders can be placed up to ${MAX_LEAD_DAYS} days ahead.`;
  } else if (cake?.available && cake.occasion) {
    // Special-occasion cakes are only made for the week before their occasion.
    const specialError = specialDateError(cake.occasion, neededOn, today);
    if (specialError) errors.neededOn = specialError;
  }

  const fulfilment = str(body.fulfilment);
  if (fulfilment !== 'pickup' && fulfilment !== 'delivery') {
    errors.fulfilment = 'Please choose pickup or delivery.';
  }

  const address = fulfilment === 'delivery' ? str(body.address) : '';
  if (fulfilment === 'delivery' && !address) errors.address = 'Please enter a delivery address.';
  else if (address.length > 300) errors.address = 'Address is too long.';

  const customerName = str(body.customerName);
  if (!customerName) errors.customerName = 'Please enter your name.';
  else if (customerName.length > 100) errors.customerName = 'Name is too long.';

  const email = str(body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    errors.email = 'Please enter a valid email address.';
  }

  const phone = str(body.phone);
  // 7–20 characters of digits, spaces (incl. the no-break spaces U+00A0, U+2007 and U+202F) and + ( ) -,
  // with at least 7 actual digits.
  if (!/^[0-9+()\- \u00A0\u2007\u202F]{7,20}$/.test(phone) || phone.replace(/\D/g, '').length < 7) {
    errors.phone = 'Please enter a valid phone number.';
  }

  const notes = str(body.notes);
  if (notes.length > 500) errors.notes = 'Notes can be at most 500 characters.';

  if (Object.keys(errors).length) return { errors };

  return {
    order: {
      cakeId,
      size,
      message,
      neededOn,
      fulfilment,
      address,
      customerName,
      email,
      phone,
      notes,
      design: design ? design.summary : '',
      totalCents: priceCents({
        basePriceCents: cake.base_price_cents, size, fulfilment,
        category: cake.category, designExtraCents: design ? design.extraCents : 0,
      }),
    },
  };
}
