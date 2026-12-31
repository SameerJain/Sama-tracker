// just enough of a browser to run the page scripts in a test, since the repo keeps its dependencies to the two the bot needs.
// innerHTML really parses, so a test works on what the code actually wrote
const VOID = new Set(['input', 'img', 'br', 'link', 'meta', 'hr', 'circle', 'line', 'rect', 'path', 'polyline']);

const camel = (name) => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

class FakeElement {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    // hidden from node's printing, or a failed check on one element prints and compares the whole page
    for (const [key, value] of [['ownerDocument', doc], ['parentNode', null], ['children', []]]) {
      Object.defineProperty(this, key, { value, writable: true });
    }
    this.nodeType = 1;
    this.attrs = {};
    this.dataset = {};
    this.listeners = {};
    this.hidden = false;
    this.value = '';
    this.ownText = '';
    this.open = false;
    this.disabled = false;
    this.checked = false;
    this.html = '';
    const element = this;
    this.style = { setProperty(key, value) { this[key] = value; } };
    this.classes = new Set();
    this.classList = {
      toggle: (name, on) => { if (on) element.classes.add(name); else element.classes.delete(name); },
      contains: (name) => element.classes.has(name),
    };
  }
  // its own text first, then what's in the elements inside it
  get textContent() { return this.ownText + this.children.map((child) => child.textContent).join(''); }
  set textContent(text) {
    this.children = [];
    this.ownText = String(text);
  }
  get className() { return [...this.classes].join(' '); }
  set className(value) { this.classes = new Set(String(value).split(/\s+/).filter(Boolean)); }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
    if (name.startsWith('data-')) this.dataset[camel(name.slice(5))] = String(value);
    if (name === 'class') this.className = value;
    if (name === 'value') this.value = String(value);
    if (name === 'checked') this.checked = true;
    if (name === 'hidden') this.hidden = true;
    if (name === 'id') this.id = value;
  }
  getAttribute(name) { return this.attrs[name] ?? null; }
  hasAttribute(name) { return name in this.attrs || (name.startsWith('data-') && camel(name.slice(5)) in this.dataset); }
  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
  // listeners here, then on up the tree, then the matching on* property, the way a real click reaches a page's delegation
  dispatch(type, event = {}) {
    const fired = { target: this, preventDefault() { fired.defaultPrevented = true; }, ...event };
    for (let node = this; node; node = node.parentNode) {
      for (const listener of node.listeners[type] ?? []) listener(fired);
      node[`on${type}`]?.(fired);
    }
    return fired;
  }
  click() { return this.dispatch('click'); }
  focus() { this.ownerDocument.activeElement = this; }
  scrollIntoView() { this.ownerDocument.scrolledTo = this; }
  getBoundingClientRect() { return this.rect ?? { left: 0, right: 100, top: 0, bottom: 100 }; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  append(...nodes) {
    for (const node of nodes) {
      if (node.parentNode) node.parentNode.children = node.parentNode.children.filter((each) => each !== node);
      node.parentNode = this;
      this.children.push(node);
    }
  }
  contains(other) { return this === other || this.children.some((child) => child.contains(other)); }
  replaceChildren() { this.children = []; }
  matches(selector) { return selector.split(',').some((one) => matchesOne(this, one.trim())); }
  closest(selector) {
    for (let node = this; node?.nodeType === 1; node = node.parentNode) if (node.matches(selector)) return node;
    return null;
  }
  querySelectorAll(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  get innerHTML() { return this.html; }
  set innerHTML(html) {
    this.html = String(html);
    this.children = [];
    this.ownText = '';
    parseInto(this, this.html);
    this.ownerDocument.onChange?.(this);
  }
  insertAdjacentHTML(position, html) {
    const goesFirst = position === 'afterbegin';
    const existing = [...this.children];
    const added = new FakeElement('div', this.ownerDocument);
    parseInto(added, String(html));
    this.append(...added.children);
    if (goesFirst) this.append(...existing);
    this.html = goesFirst ? html + this.html : this.html + html;
  }
}

function matchesOne(element, selector) {
  const match = selector.match(/^([a-z0-9]*)(?:\.([\w-]+))?(?:\[([\w-]+)(?:="?([^"\]]*)"?)?\])?$/i);
  if (!match) throw new Error(`fake-dom: unsupported selector ${selector}`);
  const [, tag, cls, attr, value] = match;
  if (tag && element.tagName !== tag.toUpperCase()) return false;
  if (cls && !element.classes.has(cls)) return false;
  if (!attr) return true;
  if (!element.hasAttribute(attr)) return false;
  return value === undefined || element.attrs[attr] === value;
}

const TAGS = new RegExp([
  /<script\b[\s\S]*?<\/script\s*>/, /<style\b[\s\S]*?<\/style\s*>/, /<!--[\s\S]*?-->/,
  /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>/, /([^<]+)/,
].map(({ source }) => source).join('|'), 'g');

// a stack of open tags over a regex. what's inside <script> and <style> isn't markup, so it's skipped
function parseInto(root, html) {
  const stack = [root];
  for (const [whole, closing, name, attrs, selfClosed, text] of html.matchAll(TAGS)) {
    if (text !== undefined) stack.at(-1).ownText += text;
    else if (whole.startsWith('<script') || whole.startsWith('<style') || whole.startsWith('<!--')) continue;
    else if (closing) {
      if (stack.length > 1) stack.pop();
    } else {
      const element = new FakeElement(name, root.ownerDocument);
      for (const [, key, value = ''] of attrs.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) element.setAttribute(key, value);
      stack.at(-1).append(element);
      if (!selfClosed && !VOID.has(name.toLowerCase())) stack.push(element);
    }
  }
}

// a document that hands back the same element for an id, whether or not the page has made one yet
export function fakeDocument() {
  const doc = new FakeElement('html', null);
  doc.ownerDocument = doc;
  doc.documentElement = doc;
  const ids = new Map();
  doc.body = new FakeElement('body', doc);
  doc.head = new FakeElement('head', doc);
  doc.append(doc.head, doc.body);
  doc.createElement = (tag) => new FakeElement(tag, doc);
  doc.getElementById = (id) => {
    if (!ids.has(id)) {
      const element = new FakeElement('div', doc);
      element.id = id;
      doc.body.append(element);
      ids.set(id, element);
    }
    return ids.get(id);
  };
  return doc;
}

export function fakeStorage(start = {}) {
  const saved = new Map(Object.entries(start));
  return {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => { saved.set(key, String(value)); },
    removeItem: (key) => { saved.delete(key); },
    saved,
  };
}

// what some in-app browsers do with storage
export const blockedStorage = () => {
  const blocked = () => { throw new Error('storage is blocked'); };
  return { getItem: blocked, setItem: blocked, removeItem: blocked };
};
