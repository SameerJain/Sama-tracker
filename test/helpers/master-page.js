// the website in a fake browser, talking to the real handler
import { fakeDocument } from './fake-dom.js';
import { logIn, request } from './website.js';
import { client } from '../../src/master/bot.js';
import { forgetRequests } from '../../src/master/index.js';
import { ownerId } from '../../src/master/usage.js';

let opened = 0;

// opens the site at an address and waits for it, logged in as the bot's owner unless it's given someone else's cookie.
// answers are handed back instead of the bot's own, one per action, and sent has every action it asked for
export async function openPage(path = '/servers/home', { cookie = logIn(ownerId(client), { name: 'Sammy' }), clipboard = true } = {}) {
  forgetRequests(ownerId(client));
  const doc = fakeDocument();
  const page = { doc, answers: [], sent: [], files: [], copied: [], intervals: [], scrolls: 0, wentTo: null, fetch: ask };
  const ip = `page-${opened += 1}`;
  let waiting = 0;

  async function ask(url, { method, body } = {}) {
    if (body) page.sent.push(JSON.parse(body));
    if (body && page.answers.length) return { ok: true, status: 200, json: async () => page.answers.shift() };
    const answer = await request(url, { method, body, ip, cookie });
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.json() };
  }

  const listeners = {};
  const win = {
    location: { pathname: path, replace: (to) => { page.wentTo = to; } },
    history: { pushState: (_, title, to) => { win.location.pathname = to; } },
    addEventListener: (type, listener) => { listeners[type] = listener; },
    scrollTo: () => { page.scrolls += 1; },
    // nothing here waits for real time to pass
    setTimeout: (run) => { run(); },
    clearTimeout() {},
    setInterval: (run) => page.intervals.push(run),
    clearInterval: (id) => { page.intervals[id - 1] = null; },
    navigator: { clipboard: { writeText: async (text) => {
      if (!clipboard) throw new Error('not allowed');
      page.copied.push(text);
    } } },
    Blob,
    URL: { createObjectURL: (blob) => { page.files.push(blob); return 'blob:copy'; }, revokeObjectURL() {} },
    fetch: async (...sent) => {
      waiting += 1;
      return page.fetch(...sent).finally(() => { waiting -= 1; });
    },
  };

  const $ = doc.getElementById;
  const all = (selector) => $('view').querySelectorAll(selector);
  const label = (each) => each.getAttribute('aria-label') ?? each.textContent;
  // a click on a link to one of the site's pages, wherever it is
  const follow = (to, event) => {
    const link = doc.createElement('a');
    link.setAttribute('href', to);
    doc.body.append(link);
    return link.dispatch('click', event);
  };
  Object.assign(page, {
    $,
    all,
    follow,
    win,
    // until every request it made is answered and drawn
    settle: async () => {
      do await new Promise(setImmediate); while (waiting);
    },
    visit: (to) => {
      follow(to);
      return page.settle();
    },
    // asks the bot for the open page again
    reload: async () => {
      const { pathname } = win.location;
      await page.visit('/account');
      await page.visit(pathname);
    },
    // the browser's back button, which changes the address first
    back: (to) => {
      win.location.pathname = to;
      listeners.popstate();
      return page.settle();
    },
    view: () => $('view').innerHTML,
    said: () => $('msg').textContent,
    title: () => $('view').querySelector('h1').textContent,
    // the last one, which is the one a question put there when there is one
    find: (selector) => all(selector).at(-1),
    labelled: (wanted) => all('button').find((button) => label(button) === wanted),
    beside: (selector) => page.find(selector).closest('.switch').querySelector('small').textContent,
    // these press or change something and wait for what comes of it
    click: async (selector) => {
      const pressed = page.find(selector);
      pressed.focus();
      pressed.click();
      await page.settle();
    },
    press: async (wanted) => {
      page.labelled(wanted).click();
      await page.settle();
    },
    openCommand: (name) => page.visit(`/servers/home/commands/${name.replaceAll(' ', '/')}`),
    flip: (selector, on) => {
      Object.assign(page.find(selector), { checked: on }).dispatch('change');
      return page.settle();
    },
    choose: (selector, value) => {
      Object.assign(page.find(selector), { value }).dispatch('change');
      return page.settle();
    },
  });

  Object.assign(globalThis, { document: doc, window: win });
  await import(`../../src/master/page/main.js?open=${opened}`);
  await page.settle();
  return page;
}
