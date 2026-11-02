// also embedded with toString() in the viewers; keep browser dependencies inside
export function openLinksInNewTabs(root = document) {
  const key = Symbol.for('samatracker.openLinksInNewTabs');
  if (root[key]) return root[key];

  const update = (link) => {
    const href = link.getAttribute('href').trim();
    // only links off our own sites get a new tab. a relative link is this site, and the series
    // pages and samatracker all live on vercel.app, so moving between them stays in the tab
    const host = /^https?:\/\/([^/?#]+)/i.exec(href)?.[1].toLowerCase();
    if (!host || host.endsWith('.vercel.app')) return;
    link.setAttribute('target', '_blank');
    const rel = new Set((link.getAttribute('rel') || '').split(/\s+/).filter(Boolean));
    rel.add('noopener');
    rel.add('noreferrer');
    link.setAttribute('rel', [...rel].join(' '));
  };
  const scan = (node) => {
    if (node.matches?.('a[href]')) update(node);
    node.querySelectorAll('a[href]').forEach(update);
  };
  scan(root);

  const observer = new MutationObserver((records) => {
    const added = new Set();
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType === 1) added.add(node);
      }
    }
    for (const node of added) {
      // a popup and its children can arrive in the same batch; scan it just once
      let parent = node.parentNode;
      while (parent && !added.has(parent)) parent = parent.parentNode;
      if (!parent) scan(node);
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  root[key] = observer;
  return observer;
}
