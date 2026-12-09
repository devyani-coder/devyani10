// "Chat to order" on WhatsApp. The shop's chat link comes from SHOP_INFO.contact.whatsapp through
// GET /api/shop (footer.js passes it in); with no number filled in, every WhatsApp button stays hidden.
// Pages can set the pre-written message, e.g. the order form puts the chosen cake, size and date in it.
// Shared state: every page script imports this same module, so they all see one link and one message.

const GREETING = "Hi Cake Shop! I'd like to order a cake.";

let chatUrl = null; // https://wa.me/<digits>, as built by the server
let message = GREETING;
const links = new Set();

function refresh() {
  for (const a of links) {
    a.classList.toggle('hidden', !chatUrl);
    if (chatUrl) a.href = `${chatUrl}?text=${encodeURIComponent(message)}`;
  }
}

/** Called by footer.js with the WhatsApp link from /api/shop (only https://wa.me/<digits> is used). */
export function setWhatsappChat(url) {
  chatUrl = typeof url === 'string' && /^https:\/\/wa\.me\/\d{7,15}$/.test(url) ? url : null;
  refresh();
}

/** The text the chat opens with. Empty or missing: the plain greeting. */
export function setWhatsappMessage(text) {
  message = typeof text === 'string' && text.trim() ? text.trim() : GREETING;
  refresh();
}

/** Makes `a` a WhatsApp link: hidden until the shop's number is known, then kept up to date. */
export function addWhatsappLink(a) {
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  links.add(a);
  refresh();
  return a;
}
