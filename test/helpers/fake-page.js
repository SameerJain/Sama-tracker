// what the series pages' scripts need on top of fake-dom.js: selectors with an id or a space in them, table rows, svg
// points, text that includes what's inside an element, and a window
import { FakeElement, fakeDocument, fakeStorage } from './fake-dom.js';

const proto = FakeElement.prototype;
const matchesOne = proto.matches;
const ancestorMatching = (node, selector) => {
  for (; node; node = node.parentNode) if (matchesOne.call(node, selector)) return node;
  return null;
};

Object.defineProperties(proto, {
  matches: {
    value(selector) {
      return selector.split(',').some((each) => {
        const steps = each.trim().replace(/#([\w-]+)/g, '[id="$1"]').split(/[ >]+/);
        if (!matchesOne.call(this, steps.pop())) return false;
        return steps.reduceRight((node, step) => node && ancestorMatching(node.parentNode, step), this) !== null;
      });
    },
  },
  textContent: {
    get() { return (this.ownText ?? '') + this.children.map((child) => child.textContent).join(''); },
    // the parser adds text to what's there, and anything else replaces it
    set(text) {
      const before = this.textContent;
      if (String(text).startsWith(before)) this.ownText = (this.ownText ?? '') + String(text).slice(before.length);
      else {
        this.children = [];
        this.ownText = String(text);
      }
    },
  },
  rows: { get() { return this.querySelectorAll('tr'); } },
  cells: { get() { return this.children.filter((child) => ['TD', 'TH'].includes(child.tagName)); } },
  cellIndex: { get() { return this.parentNode.cells.indexOf(this); } },
  viewBox: {
    get() {
      const [, , width, height] = this.getAttribute('viewBox').split(' ').map(Number);
      return { baseVal: { width, height } };
    },
  },
  replaceChildren: {
    value(...nodes) {
      this.children = [];
      this.ownText = '';
      this.append(...nodes);
    },
  },
  remove: { value() { this.parentNode.children = this.parentNode.children.filter((each) => each !== this); } },
  insertBefore: {
    value(node, next) {
      node.parentNode = this;
      this.children.splice(this.children.indexOf(next), 0, node);
    },
  },
});

// a page showing this html. observers has every observer its scripts made, and timer the interval that's running
export function fakePage(html = '') {
  const document = fakeDocument();
  document.documentElement = document;
  document.getElementById = (id) => document.querySelector(`#${id}`);
  document.createElementNS = (namespace, tag) => document.createElement(tag);
  // the parser takes a shape as closed already, so a dot's <title> lands beside it
  document.body.innerHTML = html.replace(/<\/(circle|rect)>/g, '');

  const page = { document, observers: [], timer: null };
  class Observer {
    constructor(callback, options) {
      Object.assign(this, { callback, options, watching: [] });
      page.observers.push(this);
    }
    observe(target) { this.watching.push(target); }
    disconnect() { this.watching = []; }
  }
  page.window = new FakeElement('window', document);
  Object.assign(page.window, {
    innerWidth: 1000, innerHeight: 800, localStorage: fakeStorage(), location: { protocol: 'https:' },
    MutationObserver: Observer, IntersectionObserver: Observer,
    matchMedia: () => ({ matches: false }),
    setInterval: (tick, ms) => {
      page.timer = { tick, ms };
      return 1;
    },
    clearInterval: () => { page.timer = null; },
  });
  return page;
}
