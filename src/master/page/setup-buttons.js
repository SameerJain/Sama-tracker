import { act } from './api.js';
import { settingNames } from './changes.js';
import { load } from './load.js';
import { markup } from './markup.js';
import { serverName, tell } from './page.js';
import { actions, button, plural, table } from './parts.js';

// the buttons that show what they'd do before doing it: server presets and tracking players in bulk

const ABOUT_PRESETS = {
  little: 'For following friends: their sets, placements and a weekly recap.',
  big:
    'For a big community: registration reminders and top 8s, without player tracking or a post for every set. ' +
    'Stat answers stay private.',
  trial:
    'For showing the bot to a server: nothing posts by itself, no AI helper, and only what works for anyone. ' +
    'Stat, tournament and Slippi lookups stay how they are.',
};
// a setting nobody has touched isn't saved, so this is where those start
const UNTOUCHED = { privateHelp: false, backOnline: true, sportsMainOnly: false, mentionsAnywhere: false };

function presetChanges(snap, { groups, posts, settings }) {
  const onOff = (on) => (on ? 'On' : 'Off');
  const now = { ...UNTOUCHED, ...snap.settings };
  const names = settingNames(snap);
  const differs = ([setting, value]) => JSON.stringify(value) !== JSON.stringify(now[setting]);
  return [
    ...Object.entries(groups)
      .filter(([group, on]) => on === now.commandsOff.includes(group))
      .map(([group, on]) => [snap.groups[group].label, onOff(on)]),
    ...Object.entries(posts)
      .filter(([post, on]) => on !== now[post])
      .map(([post, on]) => [snap.switches[post], onOff(on)]),
    ...Object.entries(settings)
      .filter(differs)
      .map(([setting, value]) => {
        const [name, reads] = names[setting];
        return [name, reads(value)];
      }),
  ];
}

const moveOutToPresets = ({ $, out }) => $('view').querySelector('[data-preset-details]')?.append(out);

// a preset over a half saved switch could undo either one
function stillSaving(page) {
  if (!page.saving && !page.staged.size) return false;
  tell(page, 'Finish saving the switches before applying a preset.', true);
  return true;
}

export function previewPreset(page, key) {
  const { snap, out } = page;
  moveOutToPresets(page);
  if (key === 'cancel') {
    out.innerHTML = '';
    return;
  }
  if (stillSaving(page)) return;
  const preset = snap.presets[key];
  const changes = presetChanges(snap, preset);
  out.innerHTML = markup`
    <p><b>Apply ${preset.name} to ${serverName(page)}?</b></p>
    <p>${ABOUT_PRESETS[key]}</p>
    ${changes.length ? table(['What changes', 'New setting'], changes) : markup`<p>Already using these settings.</p>`}
    ${
      key === 'trial' &&
      markup`
      <p><label><input type="checkbox" id="trial-expires"> Pause everything here after two weeks. <code>/t-o pause</code> brings
        it back.</label></p>`
    }
    ${actions(
      button(`Confirm ${preset.name}`, { class: 'primary', 'data-apply-preset': key }),
      button('Cancel', { 'data-preset': 'cancel' }),
    )}`;
}

export async function applyPreset(page, preset) {
  moveOutToPresets(page);
  if (stillSaving(page)) return;
  const server = page.snap.current;
  const expires = preset === 'trial' && page.$('trial-expires').checked;
  tell(page, 'Applying settings…');
  const { registered } = await act(page, 'apply-preset', { preset, confirmed: true, expires });
  if (page.snap.current !== server) return;
  await load(page);
  if (page.snap.current !== server || page.open) return;
  moveOutToPresets(page);
  if (registered) return tell(page, `Applied ${page.snap.presets[preset].name} to ${serverName(page)}.`);
  tell(page, 'Settings saved. Discord rejected the command list. Apply the preset again to retry.', true);
}

export async function previewTracking(page, source) {
  const server = page.snap.current;
  tell(page, 'Checking...');
  const found = await act(page, 'preview-tracking', { source, tournament: page.$('tournament-link').value });
  if (page.snap.current !== server) return;
  const { name, total, matched, adding, fits, tags, token } = found;
  const outOf = total == null ? '' : ` out of ${total}`;
  let room = '';
  if (fits < adding) room = fits ? ` There's only room for ${fits} more here.` : ' This server already tracks as many players as it can.';
  tell(page, `${name} · ${matched} matched${outOf}. ${matched - adding} already tracked. ${adding} to add to ${serverName(page)}.${room}`);
  if (!fits) return;
  page.out.insertAdjacentHTML(
    'beforeend',
    markup`
    <p>${tags.slice(0, fits).join(', ')}${fits > tags.length && '…'}</p>
    ${button(`Track ${plural(fits, 'player')}`, { 'data-track': token })}`,
  );
}

export async function trackPlayers(page, token) {
  const server = page.snap.current;
  tell(page, 'Checking...');
  const { added } = await act(page, 'track-players', { token });
  if (page.snap.current !== server) return;
  tell(page, `Added ${plural(added, 'player')} to ${serverName(page)}.`);
  await load(page);
}
