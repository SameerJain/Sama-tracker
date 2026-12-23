import { act } from './api.js';
import { load } from './load.js';
import { drawOverview } from './overview.js';
import { channelTag, once, say } from './page.js';
import { run } from './replies.js';
import { note } from './switches.js';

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
  drawOverview(page);
  note(page.$('view').querySelector(`[data-picker="${picker}"]`), page.$('msg').textContent);
}

// what only this page can change, by the action it sends: the name its value goes by, and what to say once it's saved
const PAGE_SETTINGS = {
  'help-replies': ['visibility', 'Saved who sees /help.'],
  'web-only': ['on', "Saved. Discord's picker is updated."],
  'back-online': ['on', 'Saved Back online notices.'],
  'mention-channel': ['channel', 'Saved where the Smash helper answers mentions.'],
  'sports-channel': ['channel', 'Saved the channel for Bills and Sabres fan commands.'],
  'fun-model': ['model', 'Saved the fun post model.'],
};

export function saveSetting(page, input) {
  const action = input.dataset.setting;
  const [option, saved] = PAGE_SETTINGS[action];
  const value = input.getAttribute('role') === 'switch' ? input.checked : input.value;
  const server = page.snap.current;
  return once(input, async () => {
    try {
      const { registered } = await act(page, action, { [option]: value });
      if (page.snap.current !== server) return;
      say(page, registered === false ? "Saved, but Discord didn't take the new command list yet." : saved);
    } catch (err) {
      if (page.snap.current !== server) return;
      say(page, err.message, true);
    }
    await load(page, false);
  });
}
