import { getJson, el } from '/js/common.js';
import { addWhatsappLink, setWhatsappChat } from '/js/whatsapp.js';

// Site footer on every customer page. The headings, links and badges are in each page's HTML;
// this fills in the contact details and social links from SHOP_INFO (GET /api/shop) and the year.
const year = document.getElementById('footer-year');
if (year) year.textContent = String(new Date().getFullYear());

const contactList = document.getElementById('footer-contact');
const socialList = document.getElementById('footer-socials');

// The server only sends details that are filled in, with safe links already built.
function item(row) {
  const external = row.href?.startsWith('https://');
  const value = row.href
    ? el('a', { href: row.href, text: row.value, ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) })
    : el('span', { text: row.value });
  return el('li', { class: `footer-item ${row.key}` }, el('span', { class: 'footer-label', text: `${row.label}: ` }), value);
}

const reviewsLine = document.getElementById('footer-reviews');

// Floating "Chat to order" WhatsApp button on every customer page (hidden until the shop has a number).
const footer = document.querySelector('.site-footer');
if (footer) {
  footer.after(addWhatsappLink(el('a', { class: 'whatsapp-float hidden', 'aria-label': 'Chat to order on WhatsApp (opens WhatsApp)' },
    el('span', { class: 'whatsapp-icon', 'aria-hidden': 'true', text: '💬' }),
    el('span', { class: 'whatsapp-text', text: 'Chat to order' }))));
}

if (contactList || socialList || reviewsLine || footer) {
  try {
    const { contact, reviews } = await getJson('/api/shop');
    // Approved reviews only. With none yet, the plain "Read customer reviews" link stays.
    if (reviewsLine && reviews?.count > 0) {
      const n = reviews.count;
      reviewsLine.replaceChildren(el('a', {
        href: '/reviews.html',
        text: `★ ${Number(reviews.average).toFixed(1)} from ${n} review${n === 1 ? '' : 's'}`,
      }));
    }
    const pick = (keys) => keys.flatMap((k) => contact.filter((c) => c.key === k));
    contactList?.replaceChildren(...pick(['hours', 'address', 'phone', 'email']).map(item));
    setWhatsappChat(contact.find((c) => c.key === 'whatsapp')?.href);
    const socials = pick(['instagram', 'whatsapp']);
    socialList?.replaceChildren(...(socials.length
      ? socials.map(item)
      : [el('li', { class: 'footer-soon', text: 'Follow us: coming soon.' })]));
  } catch {
    // The footer still has its links; contact details are simply left out.
  }
}
