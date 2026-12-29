import { markup } from './markup.js';

// one opened page. every other file here is handed this first, since everything it remembers belongs to it
export function newPage(doc, win) {
  const $ = (id) => doc.getElementById(id);
  return {
    doc,
    win,
    $,
    // who's logged in and the servers they can open
    me: null,
    // what the address says to show, see router.js
    route: null,
    // what the bot last sent for it, and which request that came from. current is the server's id, or the area it's for
    snap: { current: null },
    loads: 0,
    // discord ids to the names people go by
    people: new Map(),
    // the names each list offers and the ids they stand for, so a box can show a name
    picks: {},
    // the command whose page is open, or ''
    open: '',
    // the last answer. it goes under whatever asked for it, a command's Run button or the section the button is in. a page
    // is drawn again after each change, so home remembers which section, and pressed which button
    out: $('out'),
    home: 0,
    pressed: null,
    // the button that asked are you sure
    asking: null,
    // waits for a pause in typing before asking for suggestions
    typing: null,
    // switches that were flipped and aren't saved yet, and the server they belong to
    staged: new Map(),
    stagedFor: null,
    saving: false,
    saveAgain: false,
  };
}

export const nameOf = (list, id) => list.find((each) => each.id === id)?.name ?? id;
export const channelTag = ({ snap }, id) => `#${nameOf(snap.channels, id)}`;
export const roleTag = ({ snap }, id) => `@${nameOf(snap.roles, id)}`;
export const personName = ({ people }, id) => people.get(id) ?? id;
export const serverName = ({ snap }) => snap.name;
export const commandOf = ({ snap }, name) => snap.commands.find((command) => command.name === name);
export const sections = ({ $ }) => [...$('view').querySelectorAll('section')];

// where a page of the open server is
export const serverPath = ({ snap }, tab) => `/servers/${snap.current}${tab && `/${tab}`}`;
export const commandPath = (page, name) => serverPath(page, `commands/${name.replaceAll(' ', '/')}`);

// whether the bot would let this person do something. it checks again when they do
export const can = ({ snap }, action) => snap.can.includes(action);

// a button stays greyed out until what it started is done, so a double click can't run it twice. browsers take the
// keyboard off a greyed out button, so it goes back there after, or to the answer when the button's gone
export async function once(button, work) {
  if (button.disabled) return;
  const doc = button.ownerDocument;
  const hadKeyboard = doc.activeElement === button;
  button.disabled = true;
  try {
    await work();
  } finally {
    button.disabled = false;
    if (hadKeyboard && [null, doc.body].includes(doc.activeElement)) {
      (doc.body.contains(button) ? button : doc.getElementById('out')).focus({ preventScroll: true });
    }
  }
}

// the line at the top of the page
export function say({ $ }, text, bad = false) {
  $('msg').textContent = text;
  $('msg').className = bad ? 'err' : 'ok';
}

// the top line scrolls away, so a button's answer says it too
export function tell(page, text, bad = false) {
  say(page, text, bad);
  page.out.innerHTML = markup`<p class="${bad ? 'err' : 'mute'}">${text}</p>`;
}

// why something didn't work, with the way to log in again when that's all it takes
export function failed(page, err) {
  tell(page, err.message, true);
  if (!err.again) return;
  const again = `/login/start?again&next=${page.win.location.pathname}`;
  page.out.insertAdjacentHTML('beforeend', markup`<p><a class="button" href="${again}">Log in again</a></p>`);
}

// an answer goes in the section of whatever asked for it, and the keyboard goes back there once the page is drawn again
export function answerIn(page, asker) {
  const home = asker.closest('section');
  page.pressed = asker;
  page.home = sections(page).indexOf(home);
  home?.append(page.out);
}

// /wrapped only runs and turns on around new year's
export const WRAPPED_DATES = 'Only open from December 16 through January 31.';
export const outOfSeason = ({ snap }, group) => group === 'wrapped' && !snap.allowed.wrapped;
