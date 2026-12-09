import { getJson, moneyFormatter, el, allergenLine } from '/js/common.js';
import { account } from '/js/account.js';
import { drawCakePreview } from '/js/cake-preview.js';
import { addWhatsappLink, setWhatsappMessage } from '/js/whatsapp.js';

const form = document.getElementById('order-form');
const formError = document.getElementById('form-error');
const submitBtn = document.getElementById('submit');

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

let menu;
try {
  menu = await getJson('/api/menu');
} catch {
  formError.textContent = 'Sorry, the menu could not be loaded. Please refresh the page.';
  formError.classList.remove('hidden');
  submitBtn.disabled = true;
  throw new Error('menu load failed');
}

const money = moneyFormatter(menu.currency, menu.locale);
const specials = menu.specials ?? [];
const occasions = menu.occasions ?? [];
const cupcakes = menu.cupcakes ?? [];
const customCake = menu.customCake ?? null;
const cakesById = new Map([...menu.cakes, ...specials, ...cupcakes, ...(customCake ? [customCake] : [])]
  .map((c) => [String(c.id), c]));
const isCupcake = (c) => cupcakes.includes(c);
const isCustom = (c) => !!customCake && c === customCake;
const sizesOf = (c) => (isCupcake(c) ? menu.cupcakeSizes : menu.sizes);
const occasionByKey = new Map(occasions.map((o) => [o.key, o]));

// Cake dropdown, preselected from ?cake=. Special-occasion cakes are listed under their
// occasion, but only for occasions within the order window.
const cakeSelect = form.cakeId;
for (const c of menu.cakes) cakeSelect.append(el('option', { value: c.id, text: c.name }));
if (customCake) cakeSelect.append(el('option', { value: customCake.id, text: `🎨 ${customCake.name}` }));
if (cupcakes.length) {
  cakeSelect.append(el('optgroup', { label: '🧁 Cupcakes' },
    ...cupcakes.map((c) => el('option', { value: c.id, text: c.vegan ? `${c.name} (vegan)` : c.name }))));
}
for (const occ of occasions.filter((o) => o.orderable)) {
  const group = specials.filter((c) => c.occasion === occ.key);
  if (group.length) {
    cakeSelect.append(el('optgroup', { label: `${occ.emoji} ${occ.name} specials` },
      ...group.map((c) => el('option', { value: c.id, text: c.name }))));
  }
}
const wanted = new URLSearchParams(location.search).get('cake');
if (wanted && cakeSelect.querySelector(`option[value="${CSS.escape(wanted)}"]`)) cakeSelect.value = wanted;

// Sizes: cake sizes, or boxes for cupcakes. Rebuilt when the kind of item changes, keeping the same position.
const sizesBox = document.getElementById('sizes');
function renderSizes() {
  const cake = cakesById.get(cakeSelect.value);
  const sizes = sizesOf(cake);
  const keys = Object.keys(sizes);
  document.getElementById('size-label').textContent = isCupcake(cake) ? 'Box' : 'Size';
  const current = form.querySelector('input[name="size"]:checked')?.value;
  if (current && keys.includes(current)) return; // same kind of item: keep the choice
  const before = Math.max(0, [...sizesBox.querySelectorAll('input')].findIndex((i) => i.checked));
  sizesBox.replaceChildren(...keys.map((key, i) => {
    const s = sizes[key];
    const input = el('input', { type: 'radio', name: 'size', value: key });
    if (i === Math.min(before, keys.length - 1)) input.checked = true;
    const extra = s.extraCents ? ` (+${money(s.extraCents)})` : '';
    return el('label', {}, input, `${s.label}${extra}`);
  }));
}

// "Design your own cake": one set of radio buttons per group (recipe, sponge, flour, filling, topping).
const designer = document.getElementById('designer');
const designOptions = menu.designOptions ?? {};
const designGroups = Object.keys(designOptions);
const VEGAN_MARKED = ['filling', 'topping']; // every sponge and flour can be made vegan
document.getElementById('design-groups').replaceChildren(...designGroups.map((group) => {
  const opt = designOptions[group];
  return el('div', { class: 'field', 'data-field': `design-${group}` },
    el('span', { class: 'label', text: opt.label }),
    el('div', { class: 'choices' }, ...opt.choices.map((c, i) => {
      const input = el('input', { type: 'radio', name: `design-${group}`, value: c.key });
      if (i === 0) input.checked = true;
      const text = [c.label, c.note ? `(${c.note})` : '', c.extraCents ? `+${money(c.extraCents)}` : '']
        .filter(Boolean).join(' ');
      return el('label', { class: 'design-choice' }, input, text,
        c.vegan && VEGAN_MARKED.includes(group) ? el('span', { class: 'vegan-tag', title: 'Vegan', text: '🌱' }) : null);
    })));
}));

// A vegan cake can only have vegan fillings and toppings: others are disabled (and swapped out).
function applyVeganRule() {
  const vegan = form.querySelector('input[name="design-diet"]:checked')?.value === 'vegan';
  for (const group of VEGAN_MARKED) {
    const choices = designOptions[group]?.choices ?? [];
    const inputs = [...form.querySelectorAll(`input[name="design-${group}"]`)];
    inputs.forEach((input, i) => { input.disabled = vegan && !choices[i].vegan; });
    const checked = inputs.find((i) => i.checked);
    if (checked?.disabled) inputs.find((i) => !i.disabled).checked = true;
  }
}

// The design choices as { group: choice }.
function designChoices() {
  return Object.fromEntries(designGroups.map((group) => {
    const key = form.querySelector(`input[name="design-${group}"]:checked`)?.value;
    return [group, designOptions[group].choices.find((c) => c.key === key)];
  }));
}

// Show the designer for "Design your own cake" and hide the message for cupcakes.
function applyCakeKind() {
  const cake = cakesById.get(cakeSelect.value);
  designer.classList.toggle('hidden', !isCustom(cake));
  document.getElementById('message-field').classList.toggle('hidden', isCupcake(cake));
  renderSizes();
  applyVeganRule();
}
cakeSelect.addEventListener('change', applyCakeKind);
form.addEventListener('change', (e) => { if (e.target.name === 'design-diet') applyVeganRule(); });
applyCakeKind();

// Message, date, delivery
form.message.maxLength = menu.maxMessageLength;
document.getElementById('msg-max').textContent = menu.maxMessageLength;
const earliest = addDays(menu.today, menu.minLeadDays);
const latest = addDays(menu.today, menu.maxLeadDays);
const dateHint = document.getElementById('date-hint');
const shortDate = (d) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString(menu.locale, { day: 'numeric', month: 'long' });
};

// Special cakes can only be chosen for the week before their occasion (the server checks this too).
function applyDateLimits() {
  const occ = occasionByKey.get(cakesById.get(cakeSelect.value)?.occasion);
  if (!occ) {
    form.neededOn.min = earliest;
    form.neededOn.max = latest;
    dateHint.textContent = `(at least ${menu.minLeadDays} days from today)`;
    return;
  }
  const min = occ.from > earliest ? occ.from : earliest;
  form.neededOn.min = min;
  form.neededOn.max = occ.date;
  dateHint.textContent = `(${occ.name} cakes: ${shortDate(min)} – ${shortDate(occ.date)})`;
  if (!form.neededOn.value || form.neededOn.value < min || form.neededOn.value > occ.date) {
    form.neededOn.value = occ.date;
  }
}
cakeSelect.addEventListener('change', applyDateLimits);
applyDateLimits();
document.getElementById('delivery-fee').textContent = `(+${money(menu.deliveryFeeCents)})`;

const addressField = document.getElementById('address-field');

// The order as sent to the server: design choices go in "design" (only for "Design your own cake").
function currentValues() {
  const values = {};
  for (const [k, v] of new FormData(form)) if (!k.startsWith('design-')) values[k] = v;
  if (isCustom(cakesById.get(values.cakeId))) {
    values.design = Object.fromEntries(Object.entries(designChoices()).map(([g, c]) => [g, c?.key]));
  }
  return values;
}

// Live picture of a designed cake (sponge, flour, filling, topping, size, message, vegan/eggless).
const previewSvg = document.getElementById('cake-preview');
function updatePreview(v) {
  if (!previewSvg || !isCustom(cakesById.get(v.cakeId))) return;
  const picked = designChoices();
  const keys = Object.fromEntries(Object.entries(picked).map(([g, c]) => [g, c?.key]));
  const labels = Object.entries(picked).filter(([, c]) => c)
    .map(([g, c]) => `${designOptions[g].label}: ${c.label}`).join(', ');
  drawCakePreview(previewSvg, { ...keys, size: v.size, message: v.message ?? '', labels });
  // Allergens of the chosen recipe, flour, filling and topping together (sponges add none of their own).
  const keysIn = new Set(Object.values(picked).flatMap((c) => c?.allergens ?? []));
  document.getElementById('design-allergens').replaceChildren(
    allergenLine([...keysIn], menu.allergens ?? []),
    el('p', { class: 'hint', text: menu.allergenNote ?? '' }));
}

// "Send these choices on WhatsApp" (and the floating chat button): a message with what is picked so far.
// Only the order choices, never the name, email, phone or address typed below.
addWhatsappLink(document.getElementById('whatsapp-order'));
function updateWhatsappMessage(v, cake, size, total) {
  if (!cake) return setWhatsappMessage('');
  const lines = ["Hi Cake Shop! I'd like to order:", `• ${cake.name}`];
  if (size) lines.push(`• ${isCupcake(cake) ? 'Box' : 'Size'}: ${size.label}`);
  if (isCustom(cake)) {
    for (const [group, c] of Object.entries(designChoices())) if (c) lines.push(`• ${designOptions[group].label}: ${c.label}`);
  }
  if (v.message?.trim() && !isCupcake(cake)) lines.push(`• Message on the cake: "${v.message.trim()}"`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v.neededOn ?? '')) lines.push(`• Date needed: ${shortDate(v.neededOn)}`);
  lines.push(`• ${v.fulfilment === 'delivery' ? 'Delivery' : 'Pickup from the shop'}`);
  lines.push(`Total shown on the website: ${money(total)}`);
  setWhatsappMessage(lines.join('\n'));
}

function updateSummary() {
  const v = currentValues();
  updatePreview(v);
  const cake = cakesById.get(v.cakeId);
  const size = sizesOf(cake)[v.size];
  const delivery = v.fulfilment === 'delivery';
  addressField.classList.toggle('hidden', !delivery);

  const rows = [];
  if (cake) rows.push([cake.name, money(cake.base_price_cents)]);
  if (size) rows.push([size.label, size.extraCents ? money(size.extraCents) : 'included']);
  let designExtra = 0;
  if (isCustom(cake)) {
    for (const [group, c] of Object.entries(designChoices())) {
      if (!c) continue;
      designExtra += c.extraCents;
      rows.push([`${designOptions[group].label}: ${c.label}`, c.extraCents ? money(c.extraCents) : 'included']);
    }
  }
  if (delivery) rows.push(['Delivery', money(menu.deliveryFeeCents)]);

  const dl = document.getElementById('summary');
  dl.replaceChildren(...rows.flatMap(([k, val]) => [el('dt', { text: k }), el('dd', { text: val })]));

  const total = (cake?.base_price_cents ?? 0) + (size?.extraCents ?? 0) + designExtra + (delivery ? menu.deliveryFeeCents : 0);
  document.getElementById('total').textContent = cake ? money(total) : '–';
  updateWhatsappMessage(v, cake, size, total);
}

function clearErrors() {
  formError.classList.add('hidden');
  for (const f of form.querySelectorAll('.field')) {
    f.classList.remove('has-error');
    f.querySelector('.error-text')?.remove();
  }
}

function showErrors(errors) {
  let first;
  for (const [name, msg] of Object.entries(errors)) {
    const field = form.querySelector(`[data-field="${name}"]`);
    if (!field) continue;
    field.classList.add('has-error');
    field.append(el('div', { class: 'error-text', text: msg }));
    first ??= field;
  }
  formError.textContent = 'Please check the highlighted fields.';
  formError.classList.remove('hidden');
  (first ?? formError).scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Logged-in repeat customer: fill in their name, and email and phone from their last order.
// Not awaited, so the submit handler below is attached without waiting for this request.
account.then((customer) => {
  if (!customer) return;
  for (const [field, value] of [['customerName', customer.name], ['email', customer.email], ['phone', customer.phone]]) {
    if (value && !form[field].value) form[field].value = value;
  }
});

form.addEventListener('input', updateSummary);
form.addEventListener('change', updateSummary);
updateSummary();

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors();
  submitBtn.disabled = true;
  submitBtn.textContent = 'Placing order…';
  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(currentValues()),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 201) {
      location.href = `/confirmation.html?ref=${encodeURIComponent(data.ref)}`;
      return;
    }
    if (data.errors) showErrors(data.errors);
    else throw new Error(data.error || 'Order failed');
  } catch {
    formError.textContent = 'Sorry, something went wrong placing your order. Please try again.';
    formError.classList.remove('hidden');
  }
  submitBtn.disabled = false;
  submitBtn.textContent = 'Place order';
});
