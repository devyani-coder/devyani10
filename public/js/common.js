export function moneyFormatter(currency, locale) {
  const whole = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 });
  const exact = new Intl.NumberFormat(locale, { style: 'currency', currency });
  // Show ₹850 rather than ₹850.00, but keep paise when there are any.
  return (cents) => (cents % 100 === 0 ? whole : exact).format(cents / 100);
}

export function formatDate(dateStr, locale) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}

export async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

/** Tiny element helper. Text is always set via textContent (never innerHTML). */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

/**
 * The "Contains: 🌾 Gluten (wheat) · 🥛 Milk" line for a cake.
 * keys: the cake's allergen keys ([] = none of them; null = not set yet). allergens: ALLERGENS from /api/menu.
 */
export function allergenLine(keys, allergens = []) {
  // Never claim "No …" without the labels to say it, and never drop a key it can't name: ask instead.
  const named = Array.isArray(allergens) && allergens.length && Array.isArray(keys)
    && keys.every((k) => allergens.some((a) => a.key === k));
  if (!named) return el('p', { class: 'allergens', text: 'Allergens: please ask us before ordering.' });
  const found = allergens.filter((a) => keys.includes(a.key));
  if (!found.length) {
    const names = allergens.map((a) => a.label.toLowerCase());
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names.join('');
    return el('p', { class: 'allergens none', text: `No ${list} in the recipe.` });
  }
  return el('p', { class: 'allergens' },
    el('strong', { text: 'Contains: ' }), found.map((a) => `${a.icon} ${a.label}`).join(' · '));
}
