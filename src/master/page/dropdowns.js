import { act } from './api.js';
import { load } from './load.js';
import { channelTag, once, say } from './page.js';
import { run } from './replies.js';
import { note } from './switches.js';
import { draw } from './views.js';

const NEW_YORK = 'America/New_York';

// the dropdowns that run a command: which one with what, and whether the change is in the snapshot after it
const COMMANDS = {
  'stat-replies': (value) => ({
    name: 't-o feature-select',
    values: { stat_replies: value },
    isSaved: ({ settings }) => settings.statReplies === value,
  }),
  'to-role': (value) => ({ name: 't-o role set', values: { role: value }, isSaved: ({ toRole }) => toRole.id === value }),
  'main-channel': (value) => ({ name: 't-o auto-posts', values: { channel: value }, isSaved: ({ channelId }) => channelId === value }),
  // picking the main channel saves as same as main, so this goes by where the area ends up
  'area-channel': (value, area) => ({
    name: 't-o channels',
    values: value ? { [area]: value } : { same: area },
    isSaved: ({ areaChannels, channelId }) => (areaChannels[area] ?? channelId) === (value || channelId),
  }),
};

// a permission the bot is missing in the picked channel, in the small text under its answer
const missingIn = (messages) =>
  messages
    .flatMap(({ content }) => content.match(/^-# (Without|Sin) .+/gm) ?? [])
    .map((line) => line.slice(3))
    .join(' ');

// the bot can turn a dropdown's change down, like a channel it can't post in. the dropdown then goes back to what's saved
// with the reason beside it. one that saved can still say a permission is missing there
export async function pick(page, select) {
  const { picker } = select.dataset;
  const [kind, area] = picker.split(' ');
  // Not made yet and Not picked yet aren't something to save
  if (!select.value && kind !== 'area-channel') return;
  const { name, values, isSaved } = COMMANDS[kind](select.value, area);
  const before = page.snap;
  const messages = await run(page, name, values, { quiet: true });
  if (page.snap.current !== before.current) return;
  // a new server's weekly posts go by New York time until someone says otherwise, so setting it up says so
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  if (kind === 'main-channel' && !before.channelId && page.snap.channelId && page.snap.settings.timezone === NEW_YORK && timeZone !== NEW_YORK) {
    const set = await run(page, 't-o schedule', { timezone: timeZone }, { quiet: true });
    if (set) say(page, `Saved. Weekly posts go by your time zone, ${timeZone}.`);
  }
  // a request that failed has already said why
  if (messages && page.snap !== before) {
    const saved = isSaved(page.snap);
    const missing = missingIn(messages);
    if (saved && !missing) return;
    say(
      page,
      (saved ? missing : messages[0].content).replace(/<#(\d+)>/g, (_, id) => channelTag(page, id)),
      true,
    );
  }
  if (page.open) return;
  draw(page);
  note(page.$('view').querySelector(`[data-picker="${picker}"]`), page.$('msg').textContent);
}

// what only the website can change, by the action it sends: the name its value goes by, and what to say once it's saved
const PAGE_SETTINGS = {
  'help-replies': ['visibility', 'Saved who sees /help.'],
  'web-only': ['on', "Saved. Discord's picker is updated."],
  'back-online': ['on', 'Saved Back online notices.'],
  'mention-channel': ['channel', 'Saved where the Smash helper answers mentions.'],
  'sports-channel': ['channel', 'Saved the channel for Bills and Sabres fan commands.'],
  'fun-model': ['model', 'Saved the fun post model.'],
  'perks ai': ['ai', 'Saved whether AI answers there.'],
  'perks unlimited': ['unlimited', 'Saved whether the limits count there.'],
};

export function saveSetting(page, input) {
  const { setting, server } = input.dataset;
  const [option, saved] = PAGE_SETTINGS[setting];
  const [action] = setting.split(' ');
  const value = input.getAttribute('role') === 'switch' ? input.checked : input.value;
  const { current } = page.snap;
  page.pressed = input;
  return once(input, async () => {
    let problem;
    try {
      const { registered } = await act(page, action, { [option]: value }, server);
      if (page.snap.current !== current) return;
      say(page, registered === false ? "Saved, but Discord didn't take the new command list yet." : saved);
    } catch (err) {
      if (page.snap.current !== current) return;
      problem = err.message;
      say(page, problem, true);
    }
    await load(page);
    if (!problem) return;
    // the bot might not have answered that either, so what's saved goes back from the last time it did
    draw(page);
    const place = server ? `[data-server="${server}"]` : '';
    note([...page.$('view').querySelectorAll(`[data-setting="${setting}"]`)].find((each) => !place || each.matches(place)), problem);
  });
}
