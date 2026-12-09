import { ALLERGENS } from './config.js';

export const CAKE_LIMITS = {
  nameMax: 60,
  descriptionMax: 300,
  flavourMax: 40,
  recipeMax: 800, // optional; shown on the menu under "Short recipe"
  minPriceCents: 100, // ₹1
  maxPriceCents: 10_000_000, // ₹1,00,000
};

// Invisible characters are kept by trim(), so a name of only "\u200B" would look empty on the menu,
// and "Red Velvet\u200B" would get past the duplicate-name check. Two groups:
//
// INVISIBLE is always removed. These never matter in a cake's text: soft hyphen, combining
// grapheme joiner, Mongolian vowel separator, zero-width space, word joiner, invisible math
// operators, BOM, and blank "letters" (Hangul fillers, blank Braille cell). (BUG-03, BUG-09, BUG-11)
const INVISIBLE = /[\u00AD\u034F\u115F\u1160\u180E\u200B\u2060-\u2064\u2800\u3164\uFEFF\uFFA0]/g;
// IGNORABLE is kept as typed, because real text needs it: zero-width non-joiner and joiner
// (Hindi and other Indian scripts) and direction marks (Arabic, Hebrew). It is ignored when
// checking for an empty value or a duplicate name. (BUG-10, BUG-12)
const IGNORABLE = /[\u200C-\u200F\u202A-\u202E\u2066-\u2069]/g;

/** Text with the kept-but-invisible characters removed; used for empty and duplicate checks. */
export const withoutIgnorable = (s) => s.replace(IGNORABLE, '');

const str = (v) => (typeof v === 'string' ? v.replace(INVISIBLE, '').trim() : '');
const isBlank = (s) => !withoutIgnorable(s).trim();
// The same cleaning for other text people type that is shown on the site (review names and comments).
export { str as cleanText, isBlank as isBlankText };

/**
 * Checks a cake sent from the owner's cakes page.
 * `nameTaken(name)` returns true if another cake already uses that name (case-insensitive);
 * it gets the name without ignorable characters.
 * Returns { errors } (field -> message) or { cake } ready to save.
 */
export function validateCake(input, { nameTaken = () => false } = {}) {
  const body = input && typeof input === 'object' ? input : {};
  const errors = {};

  const name = str(body.name);
  if (isBlank(name)) errors.name = 'Please enter a name.';
  else if (name.length > CAKE_LIMITS.nameMax) errors.name = `Name can be at most ${CAKE_LIMITS.nameMax} characters.`;
  else if (nameTaken(withoutIgnorable(name).trim())) errors.name = 'Another cake already has this name.';

  const description = str(body.description);
  if (isBlank(description)) errors.description = 'Please enter a description.';
  else if (description.length > CAKE_LIMITS.descriptionMax) {
    errors.description = `Description can be at most ${CAKE_LIMITS.descriptionMax} characters.`;
  }

  const flavour = str(body.flavour);
  if (isBlank(flavour)) errors.flavour = 'Please enter a flavour.';
  else if (flavour.length > CAKE_LIMITS.flavourMax) {
    errors.flavour = `Flavour can be at most ${CAKE_LIMITS.flavourMax} characters.`;
  }

  // Optional. Line breaks are kept (one step per line); Windows line endings become "\n".
  const recipe = isBlank(str(body.recipe)) ? '' : str(body.recipe).replace(/\r\n?/g, '\n');
  if (recipe.length > CAKE_LIMITS.recipeMax) {
    errors.recipe = `Recipe can be at most ${CAKE_LIMITS.recipeMax} characters.`;
  }

  const basePriceCents = body.basePriceCents;
  if (
    !Number.isInteger(basePriceCents) ||
    basePriceCents < CAKE_LIMITS.minPriceCents ||
    basePriceCents > CAKE_LIMITS.maxPriceCents
  ) {
    errors.basePriceCents = 'Please enter a price between ₹1 and ₹1,00,000.';
  }

  if (typeof body.available !== 'boolean') errors.available = 'Please choose whether the cake is available.';

  // Optional, so older clients still work: a cake unless "cupcake" is chosen, and not vegan unless ticked.
  const category = body.category === undefined ? 'cake' : body.category;
  if (category !== 'cake' && category !== 'cupcake') errors.category = 'Please choose cake or cupcake.';
  const vegan = body.vegan === undefined ? false : body.vegan;
  if (typeof vegan !== 'boolean') errors.vegan = 'Please choose whether it is vegan.';

  // Optional: a list of keys from ALLERGENS (none ticked = [], shown as "none of these"), or null for
  // "not checked yet" (shown as "please ask us"). Left out = not given (the server then keeps the saved
  // value). Saved in the order of ALLERGENS, each once.
  let allergens;
  if (body.allergens === null) {
    allergens = null;
  } else if (body.allergens !== undefined) {
    const known = ALLERGENS.map((a) => a.key);
    if (!Array.isArray(body.allergens) || !body.allergens.every((k) => known.includes(k))) {
      errors.allergens = 'Please tick allergens from the list.';
    } else {
      allergens = known.filter((k) => body.allergens.includes(k));
    }
  }

  if (Object.keys(errors).length) return { errors };
  const cake = { name, description, flavour, recipe, basePriceCents, available: body.available, category, vegan };
  if (allergens !== undefined) cake.allergens = allergens; // only when given (null = "not checked yet")
  return { cake };
}
