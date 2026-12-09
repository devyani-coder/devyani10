import { DESIGN_OPTIONS } from './config.js';

// The groups a designed cake needs, in the order they are shown and written in the summary.
export const DESIGN_GROUPS = Object.keys(DESIGN_OPTIONS);

/** Label for a choice, with its note: "Almond flour (contains nuts)". */
export function choiceLabel(choice) {
  return choice.note ? `${choice.label} (${choice.note})` : choice.label;
}

/**
 * Checks the choices for "Design your own cake". `input` is { diet, sponge, flour, filling, topping }
 * with each value a choice key from DESIGN_OPTIONS. A vegan cake may only use vegan fillings and
 * toppings (every sponge and flour is made plant-based for a vegan cake).
 * Returns { errors } (field "design-<group>" -> message) or
 * { design: { choices: { group: key }, extraCents, vegan, summary } }.
 */
export function validateDesign(input) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const errors = {};
  const picked = {};

  for (const group of DESIGN_GROUPS) {
    const key = typeof body[group] === 'string' ? body[group].trim() : '';
    const choice = DESIGN_OPTIONS[group].choices.find((c) => c.key === key);
    if (!choice) errors[`design-${group}`] = `Please choose a ${DESIGN_OPTIONS[group].label.toLowerCase()}.`;
    else picked[group] = choice;
  }

  const vegan = picked.diet?.key === 'vegan';
  if (vegan) {
    for (const group of DESIGN_GROUPS) {
      if (picked[group] && !picked[group].vegan && group !== 'diet') {
        errors[`design-${group}`] = `${picked[group].label} isn't vegan. Please choose one marked Vegan.`;
      }
    }
  }

  if (Object.keys(errors).length) return { errors };

  const extraCents = DESIGN_GROUPS.reduce((sum, g) => sum + picked[g].extraCents, 0);
  // e.g. "Vegan (no eggs or dairy) · Chocolate sponge · Ragi (finger millet) flour · Strawberry compote filling · Fresh fruit topping"
  const summary = [
    choiceLabel(picked.diet),
    `${choiceLabel(picked.sponge)} sponge`,
    `${choiceLabel(picked.flour)} flour`,
    `${choiceLabel(picked.filling)} filling`,
    picked.topping.key === 'none' ? 'No topping' : `${choiceLabel(picked.topping)} topping`,
  ].join(' · ');
  return {
    design: {
      choices: Object.fromEntries(DESIGN_GROUPS.map((g) => [g, picked[g].key])),
      extraCents,
      vegan,
      summary,
    },
  };
}
