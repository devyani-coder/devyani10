import { el } from '/js/common.js';

// The "Log in" button in the header. When a repeat customer is logged in it shows their name
// and a "Log out" button instead. Other scripts can `await account` to get the customer (or null).
async function loadAccount() {
  try {
    const res = await fetch('/api/account', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()).customer;
  } catch {
    return null;
  }
}

export const account = loadAccount();

const link = document.getElementById('account-link');
if (link) {
  // After logging in, come back to this page (e.g. the order form with its cake still chosen).
  link.href = `/login.html?next=${encodeURIComponent(location.pathname + location.search)}`;
  const customer = await account;
  if (customer) {
    const logout = el('button', { type: 'button', class: 'button small secondary', text: 'Log out' });
    logout.addEventListener('click', async () => {
      logout.disabled = true;
      await fetch('/api/account/logout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      }).catch(() => {});
      location.reload();
    });
    link.replaceWith(el('span', { class: 'account' }, el('span', { class: 'hello', text: `Hi, ${customer.name}` }), logout));
  }
}
