import { field, readValues, suggest } from './fields.js';
import { markup } from './markup.js';
import { WRAPPED_DATES, channelTag, commandOf, once, outOfSeason, serverPath } from './page.js';
import { actions, button } from './parts.js';
import { run } from './replies.js';

const TYPING_PAUSE_MS = 250;

// what the buttons on a command's page do, and which of them it gets
function runNote(page) {
  const { snap, open } = page;
  const warn = (text) => markup`<p class="warn">${text}</p>`;
  const at = (tab, name) => markup`<a href="${serverPath(page, tab)}">${name}</a>`;
  if (snap.stopped) return warn('The bot is stopped, so commands have to wait until its owner starts it again.');
  if (outOfSeason(page, open)) return warn(WRAPPED_DATES);
  if (snap.off.includes(open)) {
    return warn(markup`Turned off in this server, so it can't run in Discord. Turn it
      on under ${at('features', 'Features')}. <b>Run here</b> still works, and shows the answer only on this page.`);
  }
  if (!snap.channelId) {
    return warn(markup`This server has no bot channel yet, so nothing can post in Discord.
      Pick one under ${at('posts', 'Posts and channels')}.`);
  }
  const who = markup`Runs as <b>${snap.runsAs}</b>.`;
  if (snap.discordOnly.includes(open)) {
    return markup`<p class="about">${who} This one pings people, so it only runs in Discord.</p>`;
  }
  const statsChannel = snap.statCommands.includes(open) && snap.areaChannels.stats;
  return markup`
    <p class="about">
      ${who} <b>Run here</b> shows the answer only on this page. <b>Run in Discord</b> also posts it
      in ${channelTag(page, statsChannel || snap.channelId)}, unless the answer is private.
    </p>`;
}

// boxes with an autocomplete start with its first choices, and ask again once the typing stops. one for a
// person only does the second, since it has names already
function suggestWhileTyping(page) {
  const { $, win } = page;
  const boxes = [...$('opts').querySelectorAll('input')].filter((input) => input.getAttribute('list'));
  for (const box of boxes) if (box.getAttribute('list') !== 'people') suggest(page, box);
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
  const { $, snap, out } = page;
  const command = commandOf(page, name);
  page.open = name;
  page.picks = { people: page.picks.people };
  $('view').innerHTML = markup`
    <p><a href="${serverPath(page, 'commands')}">All commands</a></p>
    <h1 tabindex="-1">/${name}</h1>
    <p class="lead">${command.description}</p>
    ${runNote(page)}
    <div id="opts"></div>
    ${actions(
      button('Run here', { id: 'here', hidden: snap.discordOnly.includes(name) || outOfSeason(page, name) }),
      button('Run in Discord', { id: 'run', class: 'primary', hidden: snap.off.includes(name) }),
    )}`;
  $('view').append(out);
  // a server that switched a kind of ping off has nothing to turn on
  const isOffered = (option) => name !== 'notification-settings' || snap.notificationOptions.includes(option.name);
  const offered = command.options.filter(isOffered);
  $('opts').innerHTML = offered.length
    ? markup`${offered.map((option) => field(page, option))}`
    : markup`<p class="mute">Nothing to fill in.</p>`;
  $('here').onclick = () => once($('here'), () => run(page, name, readValues(page)));
  $('run').onclick = () => once($('run'), () => run(page, name, readValues(page), { discord: true }));
  suggestWhileTyping(page);
}
