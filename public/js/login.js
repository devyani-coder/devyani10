import { el } from '/js/common.js';

// Where to go after logging in: only a path on this site (never "//other-site" or a full URL).
// Resolved the way the browser will, because it drops tabs/new lines and reads "\" as "/":
// "/<tab>/other-site" would otherwise become "//other-site".
function nextPage() {
  const next = new URLSearchParams(location.search).get('next') || '/';
  if (!next.startsWith('/')) return '/';
  try {
    const url = new URL(next, location.origin);
    if (url.origin === location.origin) return url.pathname + url.search + url.hash;
  } catch {
    // not a valid address: fall through to the menu
  }
  return '/';
}

const res = await fetch('/api/account', { cache: 'no-store' }).catch(() => null);
const data = res?.ok ? await res.json() : { customer: null, limits: null };

if (data.customer) {
  document.getElementById('who').textContent = data.customer.name;
  document.getElementById('logged-in').classList.remove('hidden');
  document.getElementById('forms').classList.add('hidden');
}

const L = data.limits;
if (L) {
  document.getElementById('username-hint').textContent =
    `(${L.usernameMin}–${L.usernameMax} letters, numbers, . _ -)`;
  document.getElementById('password-hint').textContent =
    `(at least ${L.passwordMin} characters, with a letter and a number)`;
  for (const input of document.querySelectorAll('input[name="username"]')) input.maxLength = L.usernameMax;
  for (const input of document.querySelectorAll('input[name="password"]')) input.maxLength = L.passwordMax;
  document.getElementById('reg-name').maxLength = L.nameMax;
}

function clearErrors(form) {
  form.querySelector('[data-form-error]').classList.add('hidden');
  for (const f of form.querySelectorAll('.field')) {
    f.classList.remove('has-error');
    f.querySelector('.error-text')?.remove();
  }
}

// Field errors go next to the field; "form" errors (wrong password, locked) go at the top.
function showErrors(form, errors) {
  const formError = form.querySelector('[data-form-error]');
  for (const [name, msg] of Object.entries(errors)) {
    const field = form.querySelector(`[data-field="${name}"]`);
    if (field) {
      field.classList.add('has-error');
      field.append(el('div', { class: 'error-text', text: msg }));
    } else {
      formError.textContent = msg;
      formError.classList.remove('hidden');
    }
  }
}

// Quick checks on the login form before sending, using the same rules as the server
// (src/customers.js validateLogin). The server checks again; this only saves a round trip.
function checkLogin({ username = '', password = '' }) {
  const errors = {};
  const u = username.trim().toLowerCase();
  if (!u) errors.username = 'Please enter your username.';
  else if (L && (u.length < L.usernameMin || u.length > L.usernameMax)) {
    errors.username = `Usernames are ${L.usernameMin}–${L.usernameMax} characters long.`;
  } else if (!/^[a-z0-9][a-z0-9._-]*$/.test(u)) {
    errors.username = 'Usernames only use letters, numbers, dots, dashes and underscores, and start with a letter or number.';
  }
  if (!password) errors.password = 'Please enter your password.';
  else if (L && (password.length < L.passwordMin || password.length > L.passwordMax)) {
    errors.password = `Passwords are ${L.passwordMin}–${L.passwordMax} characters long.`;
  } else if (!/\p{L}/u.test(password) || !/\p{Nd}/u.test(password)) {
    errors.password = 'Passwords contain at least one letter and one number.';
  }
  return errors;
}

function wire(form, url, busyText, check) {
  const button = form.querySelector('button[type="submit"]');
  const idleText = button.textContent;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const problems = check ? check(Object.fromEntries(new FormData(form))) : {};
    if (Object.keys(problems).length) {
      showErrors(form, problems);
      return;
    }
    button.disabled = true;
    button.textContent = busyText;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        location.href = nextPage();
        return;
      }
      if (body.errors) showErrors(form, body.errors);
      else throw new Error(body.error || 'failed');
    } catch {
      showErrors(form, { form: 'Sorry, something went wrong. Please try again.' });
    }
    button.disabled = false;
    button.textContent = idleText;
  });
}

wire(document.getElementById('login-form'), '/api/account/login', 'Logging in…', checkLogin);
wire(document.getElementById('register-form'), '/api/account/register', 'Creating account…');
