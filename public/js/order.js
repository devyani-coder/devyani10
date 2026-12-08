import { getJson, moneyFormatter, el } from '/js/common.js';
import { account } from '/js/account.js';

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
const cakesById = new Map([...menu.cakes, ...specials].map((c) => [String(c.id), c]));
const occasionByKey = new Map(occasions.map((o) => [o.key, o]));

// Cake dropdown, preselected from ?cake=. Special-occasion cakes are listed under their
// occasion, but only for occasions within the order window.
const cakeSelect = form.cakeId;
for (const c of menu.cakes) cakeSelect.append(el('option', { value: c.id, text: c.name }));
for (const occ of occasions.filter((o) => o.orderable)) {
  const group = specials.filter((c) => c.occasion === occ.key);
  if (group.length) {
    cakeSelect.append(el('optgroup', { label: `${occ.emoji} ${occ.name} specials` },
      ...group.map((c) => el('option', { value: c.id, text: c.name }))));
  }
}
const wanted = new URLSearchParams(location.search).get('cake');
if (wanted && cakeSelect.querySelector(`option[value="${CSS.escape(wanted)}"]`)) cakeSelect.value = wanted;

// Sizes
const sizesBox = document.getElementById('sizes');
Object.entries(menu.sizes).forEach(([key, s], i) => {
  const input = el('input', { type: 'radio', name: 'size', value: key });
  if (i === 0) input.checked = true;
  const extra = s.extraCents ? ` (+${money(s.extraCents)})` : '';
  sizesBox.append(el('label', {}, input, `${s.label}${extra}`));
});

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

function currentValues() {
  return Object.fromEntries(new FormData(form));
}

function updateSummary() {
  const v = currentValues();
  const cake = cakesById.get(v.cakeId);
  const size = menu.sizes[v.size];
  const delivery = v.fulfilment === 'delivery';
  addressField.classList.toggle('hidden', !delivery);

  const rows = [];
  if (cake) rows.push([cake.name, money(cake.base_price_cents)]);
  if (size) rows.push([size.label, size.extraCents ? money(size.extraCents) : 'included']);
  if (delivery) rows.push(['Delivery', money(menu.deliveryFeeCents)]);

  const dl = document.getElementById('summary');
  dl.replaceChildren(...rows.flatMap(([k, val]) => [el('dt', { text: k }), el('dd', { text: val })]));

  const total = (cake?.base_price_cents ?? 0) + (size?.extraCents ?? 0) + (delivery ? menu.deliveryFeeCents : 0);
  document.getElementById('total').textContent = cake ? money(total) : '–';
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
