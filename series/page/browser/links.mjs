// a link off our own sites opens a new tab, popups' links included
export function openLinksInNewTabs(document, window) {
  const update = (link) => {
    // a relative link is this site, and the series pages all live on vercel.app, so moving between them stays in the tab
    const host = /^https?:\/\/([^/?#]+)/i.exec(link.getAttribute('href').trim())?.[1].toLowerCase();
    if (!host || host.endsWith('.vercel.app')) return;
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer');
  };
  document.querySelectorAll('a[href]').forEach(update);

  const observer = new window.MutationObserver((records) => {
    for (const node of records.flatMap((record) => [...record.addedNodes])) {
      if (node.nodeType !== 1) continue;
      if (node.matches('a[href]')) update(node);
      node.querySelectorAll('a[href]').forEach(update);
    }
  });
  observer.observe(document, { childList: true, subtree: true });
}
