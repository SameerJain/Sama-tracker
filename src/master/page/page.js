import { markup } from './markup.js';

// one opened control panel. every other file here is handed this page first, since everything it remembers belongs to it
export function newPage(doc, win) {
  const $ = (id) => doc.getElementById(id);
  return {
    doc,
    win,
    $,
    password: '',
    // what the bot last sent about the picked server, and which request that came from
    snap: null,
    loads: 0,
    // discord ids to the names people go by
    people: new Map(),
    // the names each list offers and the ids they stand for, so a box can show a name
    picks: {},
    // the command whose page is open, or '' for the overview
    open: '',
    // the last answer. it goes under whatever asked for it, a command's Run button or the overview section the button is
    // in. the overview is drawn again after each command, so home remembers which section
    out: $('out'),
    home: 0,
    // the emergency button that's waiting for a yes
    confirming: '',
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
export const serverName = ({ snap }) => nameOf(snap.servers, snap.current) ?? 'this server';
export const commandOf = ({ snap }, name) => snap.commands.find((command) => command.name === name);
export const sections = ({ $ }) => [...$('view').querySelectorAll('section')];

// some in-app browsers block storage, which only costs typing the password again
export function inStorage({ win }, use) {
  try {
    return use(win.sessionStorage);
  } catch {
    return null;
  }
}

// a button stays greyed out until what it started is done, so a double click can't run it twice
export async function once(button, work) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    await work();
  } finally {
    button.disabled = false;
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
