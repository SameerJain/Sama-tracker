// the menu marks the card being read and keeps that link in view, up and down on a computer and sideways on a phone
export function followMenu(document, window) {
  if (!('IntersectionObserver' in window)) return;
  const nav = document.querySelector('nav.side');
  const links = new Map([...nav.querySelectorAll('a')].map((link) => [link.getAttribute('href').slice(1), link]));

  const reveal = (link) => {
    if (nav.scrollHeight > nav.clientHeight + 1) nav.scrollTop = link.offsetTop - (nav.clientHeight - link.offsetHeight) / 2;
    if (nav.scrollWidth > nav.clientWidth + 1) nav.scrollLeft = link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2;
  };
  const watcher = new window.IntersectionObserver(
    (seen) => {
      for (const { target } of seen.filter((entry) => entry.isIntersecting)) {
        links.forEach((link, id) => link.classList.toggle('active', id === target.id));
        if (links.has(target.id)) reveal(links.get(target.id));
      }
    },
    { rootMargin: '-15% 0px -75% 0px' },
  );
  document.querySelectorAll('.card[id]').forEach((card) => watcher.observe(card));
}
