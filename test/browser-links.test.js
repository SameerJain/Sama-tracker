import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { openLinksInNewTabs } from '../series/shared/browser-links.mjs';
import { CLIENT_JS_SORT, CLIENT_JS_UI } from '../series/shared/page.mjs';

class Element {
  constructor(tag = 'div', attributes = {}) {
    this.tagName = tag.toUpperCase();
    this.nodeType = 1;
    this.attributes = { ...attributes };
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.textContent = '';
    this.queries = 0;
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  matches(selector) {
    if (selector === 'a[href]') return this.tagName === 'A' && this.getAttribute('href') !== null;
    return this.tagName === selector.toUpperCase();
  }
  querySelectorAll(selector) {
    this.queries++;
    const found = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
  appendChild(child) {
    if (child.parentNode) {
      const siblings = child.parentNode.children;
      siblings.splice(siblings.indexOf(child), 1);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...children) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    for (const child of children) this.appendChild(child);
  }
  get rows() { return this.querySelectorAll('tr'); }
  get cells() { return this.children.filter((child) => ['TH', 'TD'].includes(child.tagName)); }
}

const link = (href, attributes = {}) => new Element('a', href === null ? attributes : { href, ...attributes });
const assertNewTab = (a) => {
  assert.equal(a.getAttribute('target'), '_blank');
  const rel = a.getAttribute('rel').split(/\s+/);
  assert.ok(rel.includes('noopener'));
  assert.ok(rel.includes('noreferrer'));
};

function browser() {
  const document = new Element('document');
  document.nodeType = 9;
  document.body = document.appendChild(new Element('body'));
  const observers = [];
  class MutationObserver {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(root, options) { this.root = root; this.options = options; }
    deliver(...addedNodes) { this.callback([{ addedNodes }]); }
  }
  const context = { document, MutationObserver };
  const init = (root = document) => runInNewContext(`(${openLinksInNewTabs.toString()})(root)`, { ...context, root });
  return { document, observers, context, init };
}

test('only links off our own sites open a new tab', () => {
  const { document, init } = browser();
  const external = ['https://start.gg/tournament/local', 'https://www.start.gg/user/abcd1234', 'https://slippi.gg/user/abc-123', 'HTTP://example.com/page']
    .map((href) => document.body.appendChild(link(href)));
  const ours = ['royale.html', '../index.html', '/players/42', 'https://ub-smash.vercel.app', 'https://monday-night-smashball.vercel.app/', 'https://samatracker.vercel.app/?a=1']
    .map((href) => document.body.appendChild(link(href)));
  const anchors = ['#runs', '#', '  #attendance', '', null].map((href) => document.body.appendChild(link(href, { target: '_self', rel: 'author' })));
  const before = anchors.map((a) => ({ ...a.attributes }));
  const credited = document.body.appendChild(link('https://example.com', { target: '_self', rel: 'nofollow author noopener' }));
  init();
  external.forEach(assertNewTab);
  assertNewTab(credited);
  assert.equal(credited.getAttribute('rel'), 'nofollow author noopener noreferrer');
  assert.deepEqual(anchors.map((a) => a.attributes), before);
  for (const a of ours) assert.equal(a.getAttribute('target'), null, a.getAttribute('href'));
});

test('handles direct and nested popup links while scanning only new subtrees once per batch', () => {
  const { document, observers, init } = browser();
  init();
  const scans = document.queries;
  const popup = document.body.appendChild(new Element());
  const nested = popup.appendChild(new Element());
  const player = nested.appendChild(link('https://www.start.gg/user/7'));
  const anchor = nested.appendChild(link('#wins'));
  const tournament = document.body.appendChild(link('https://start.gg/tournament/new'));
  observers[0].deliver(popup, nested, player, anchor, tournament, { nodeType: 3 });
  assertNewTab(player);
  assertNewTab(tournament);
  assert.deepEqual(anchor.attributes, { href: '#wins' });
  assert.equal(document.queries, scans, 'mutations must not rescan the document');
  assert.equal(popup.queries, 1);
  assert.equal(nested.queries, 0, 'the popup scan already covered its descendants');
  assert.equal(player.queries, 0);
  assert.equal(tournament.queries, 1);

  const later = nested.appendChild(link('https://start.gg/later'));
  observers[0].deliver(later);
  assertNewTab(later);
});

test('initialization is idempotent per root and stays inside the supplied scope', () => {
  const { document, observers, init } = browser();
  const outside = document.body.appendChild(link('https://start.gg/outside'));
  const scope = document.body.appendChild(new Element());
  const inside = scope.appendChild(link('https://start.gg/inside'));
  const observer = init(scope);
  assertNewTab(inside);
  assert.deepEqual(outside.attributes, { href: 'https://start.gg/outside' });
  assert.equal(init(scope), observer);
  assert.equal(observers.length, 1);
  assert.equal(observer.root, scope);
  assert.deepEqual({ ...observer.options }, { childList: true, subtree: true });
  const directRoot = document.body.appendChild(link('https://start.gg/standalone'));
  init(directRoot);
  assertNewTab(directRoot);
  assert.equal(observers.length, 2);
});

test('CLIENT_JS_UI embeds and invokes the self-contained helper with document as the default root', () => {
  const { document, context, observers } = browser();
  const player = document.body.appendChild(link('https://start.gg/user/abcd1234'));
  const anchor = document.body.appendChild(link('#runs'));
  document.createElement = (tag) => new Element(tag);
  document.getElementById = () => new Element('button');
  document.addEventListener = () => {};
  runInNewContext(CLIENT_JS_UI, context);
  assertNewTab(player);
  assert.deepEqual(anchor.attributes, { href: '#runs' });
  assert.equal(observers.length, 1);
  assert.equal(observers[0].root, document);
  const popupLink = document.body.appendChild(link('https://start.gg/user/2'));
  observers[0].deliver(popupLink);
  assertNewTab(popupLink);
});

const row = (tag, values) => {
  const tr = new Element('tr');
  for (const value of values) tr.appendChild(Object.assign(new Element(tag), { textContent: value }));
  return tr;
};

test('sorting retains timeline rows in their tbody so replacement cannot leave stale winners', () => {
  const { document, context } = browser();
  const table = document.body.appendChild(new Element('table'));
  const head = table.appendChild(new Element('thead')).appendChild(row('th', ['Player', 'Wins']));
  const body = table.appendChild(new Element('tbody', { id: 'runs-winners' }));
  const first = body.appendChild(row('td', ['Zulu', '10']));
  const second = body.appendChild(row('td', ['Alpha', '2']));
  let applied = 0;
  table._apply = () => applied++;
  runInNewContext(CLIENT_JS_SORT, context);
  head.cells[1].onclick();
  assert.deepEqual(body.children, [second, first], 'sort numeric values, not their text');
  assert.ok(body.children.every((r) => r.parentNode === body));
  head.cells[1].onclick();
  assert.deepEqual(body.children, [first, second]);
  assert.equal(applied, 2);
  body.replaceChildren(row('td', ['New winner', '1']));
  assert.equal(table.rows.length, 2, 'replacing the leaderboard removes every old row');
  assert.equal(table.rows[1].cells[0].textContent, 'New winner');
  assert.deepEqual(table.children.map((node) => node.tagName), ['THEAD', 'TBODY']);
  head.cells[0].onclick();
  assert.equal(table.rows.length, 2);
});

test('sorting also works when the browser puts the header and data in one implicit tbody', () => {
  const { document, context } = browser();
  const table = document.body.appendChild(new Element('table'));
  const body = table.appendChild(new Element('tbody'));
  const head = body.appendChild(row('th', ['Player']));
  const zulu = body.appendChild(row('td', ['Zulu']));
  const alpha = body.appendChild(row('td', ['Alpha']));
  runInNewContext(CLIENT_JS_SORT, context);
  head.cells[0].onclick();
  assert.deepEqual(body.children, [head, alpha, zulu]);
  head.cells[0].onclick();
  assert.deepEqual(body.children, [head, zulu, alpha]);
  assert.deepEqual(table.children, [body]);
});
