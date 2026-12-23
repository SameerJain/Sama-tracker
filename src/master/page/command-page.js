import { field, readValues, suggest } from './fields.js';
import { markup } from './markup.js';
import { drawNav } from './overview.js';
import { channelTag, commandOf, once } from './page.js';
import { actions, button, openButton } from './parts.js';
import { run } from './replies.js';

// these only exist to ping people. run anywhere else they'd use up their cooldown with nobody pinged
const DISCORD_ONLY = ['registration-warn', 'matchmaking search'];
const TYPING_PAUSE_MS = 250;

// what the buttons on a command's page do, and which of them it gets
function runNote(page) {
  const { snap, open } = page;
  const warn = (text) => markup`<p class="posts">${text}</p>`;
  if (snap.emergency.killed) return warn('The bot is stopped. Only /sama-status works, and it answers only on this page.');
  if (snap.off.includes(open)) {
    return warn("Turned off in this server, so it can't run in Discord. Turn it on under Features on the Overview page.");
  }
  if (!snap.channelId) {
    return warn(markup`This server has no bot channel yet, so nothing can post in Discord.
      Pick one under Channels on the Overview page.`);
  }
  const who = markup`Runs as <b>${snap.runsAs}</b>, the bot's owner. Typed in Discord, it runs as whoever typed it.`;
  if (DISCORD_ONLY.includes(open)) {
    return markup`<p class="about">${who} This one pings people, so it only runs in Discord.</p>`;
  }
  const statsChannel = snap.groups.stats.commands.includes(open) && snap.areaChannels.stats;
  return markup`
    <p class="about">
      ${who} <b>Run here</b> shows the answer only on this page. <b>Run in Discord</b> also posts it
      in ${channelTag(page, statsChannel || snap.channelId)}, unless the answer is private.
    </p>`;
}

// boxes with an autocomplete start with its first choices, and ask again once the typing stops
function suggestWhileTyping(page) {
  const { $, win } = page;
  const boxes = [...$('opts').querySelectorAll('input')].filter((input) => input.getAttribute('list')?.startsWith('ac-'));
  for (const box of boxes) suggest(page, box);
  $('opts').oninput = ({ target }) => {
    if (!boxes.includes(target)) return;
    win.clearTimeout(page.typing);
    // a picked name has nothing left to look up, and asking again would lose its id
    if (page.picks[target.getAttribute('list')]?.has(target.value)) return;
    page.typing = win.setTimeout(() => suggest(page, target), TYPING_PAUSE_MS);
  };
}

// one command's page: what it does, its options and where to run it
export function openCommand(page, name) {
  const { $, win, snap, out } = page;
  const command = commandOf(page, name);
  page.open = name;
  page.picks = { people: page.picks.people };
  drawNav(page);
  // the web address never changes, so the browser's Back would leave the panel: this goes to the overview instead
  $('view').innerHTML = markup`
    <p>${openButton('', '← Overview')}</p>
    <h2>/${name}</h2>
    <p class="lead">${command.description}</p>
    ${runNote(page)}
    <div id="opts"></div>
    ${actions(
      button('Run here', { id: 'here', hidden: DISCORD_ONLY.includes(name) }),
      button('Run in Discord', { id: 'run', class: 'primary', hidden: snap.off.includes(name) }),
    )}`;
  out.innerHTML = '';
  $('view').append(out);
  const offered =
    name === 'notification-settings' ? command.options.filter((option) => snap.notificationOptions.includes(option.name)) : command.options;
  $('opts').innerHTML = offered.length
    ? markup`${offered.map((option) => field(page, option))}`
    : markup`<p class="mute">Nothing to fill in.</p>`;
  $('here').onclick = () => once($('here'), () => run(page, name, readValues(page)));
  $('run').onclick = () => once($('run'), () => run(page, name, readValues(page), { discord: true }));
  suggestWhileTyping(page);
  // last, so a history that won't take it can't leave the page half drawn
  win.history.pushState({ open: name }, '');
}
