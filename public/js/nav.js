// Hamburger menu in the header of the customer pages.
// The ☰ button opens a small panel of links; Escape, a click outside, or choosing a link closes it.
const nav = document.querySelector('.site-nav');
const toggle = nav?.querySelector('.menu-toggle');
const panel = nav?.querySelector('.menu-panel');

function setOpen(open, { focusButton = false } = {}) {
  nav.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  if (open) panel.querySelector('a')?.focus();
  else if (focusButton) toggle.focus();
}

if (nav && toggle && panel) {
  toggle.addEventListener('click', () => setOpen(!nav.classList.contains('open')));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('open')) setOpen(false, { focusButton: true });
  });

  // pointerdown rather than click: iPhone Safari doesn't send clicks for taps on plain text.
  document.addEventListener('pointerdown', (e) => {
    if (nav.classList.contains('open') && !nav.contains(e.target)) setOpen(false);
  });

  // Keyboard users tabbing past the last link close the menu too.
  nav.addEventListener('focusout', (e) => {
    if (nav.classList.contains('open') && e.relatedTarget && !nav.contains(e.relatedTarget)) setOpen(false);
  });

  panel.addEventListener('click', (e) => {
    if (e.target.closest('a')) setOpen(false);
  });
}
