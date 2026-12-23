import { DAYS } from '../changes.js';
import { attributes, markup } from '../markup.js';
import { actionButton, actions, button, dropdown, facts, openButton, runButton, section, table, toggle } from '../parts.js';

// discord's numbers for the channels a post can go in
const TEXT = 0;
const ANNOUNCEMENT = 5;

function commandCell({ snap }, group) {
  const { label, commands } = snap.groups[group];
  // the Apps menu ones have capitals and no slash
  const shown = (name) => (/[A-Z]/.test(name) ? name : markup`<code>/${name}</code>`);
  return markup`
    ${toggle({ 'data-group-switch': group }, label, !snap.settings.commandsOff.includes(group))}
    ${commands.map((name) => markup` ${shown(name)}`)}`;
}

const postCell = ({ snap }, post) => markup`
  ${toggle({ 'data-settings-switch': post }, snap.switches[post], snap.settings[post])} ${snap.switches[post]}
  <small>${snap.about[post]}</small>`;

// one row per feature: its commands with their /t-o feature-select switch, and its automatic posts with their
// /t-o auto-posts and /t-o standings switches. a post's switch is also the default for every tracked tournament
export function features(page) {
  const { snap } = page;
  const { settings } = snap;
  const rows = snap.features.map(({ label, group, posts = [] }) => [
    label,
    group && commandCell(page, group),
    posts.map((post) => postCell(page, post)),
  ]);
  const statAnswers = { 'data-picker': 'stat-replies', 'aria-label': 'Who sees stat answers' };
  const help = { 'data-setting': 'help-replies', 'aria-label': 'Who sees /help' };
  return section(
    'Features',
    'Switches save as soon as you flip them. Turning commands off hides them in Discord, and nothing you saved is lost.',
    markup`
      <h3>Server presets</h3>
      <p class="about">Set many switches at once. You see what changes before it saves.</p>
      ${actions(
        button('Little server', { 'data-preset': 'little' }),
        button('Big server', { 'data-preset': 'big' }),
        button('Trial Mode', { 'data-preset': 'trial' }),
      )}
      <div data-preset-details aria-live="polite"></div>
      ${table(['Feature', 'Commands', 'Automatic posts'], rows)}
      ${facts(
        [
          'Who sees stat answers',
          markup`
          ${dropdown(statAnswers, Object.entries(snap.statReplyModes), settings.statReplies)}
          <small>/scout and /run are always private.</small>`,
        ],
        [
          'Who sees /help',
          dropdown(
            help,
            [
              ['public', 'Everyone in the channel'],
              ['private', 'Only the person who asked'],
            ],
            settings.privateHelp ? 'private' : 'public',
          ),
        ],
        [
          'Website-only controls',
          markup`
          ${toggle({ 'data-setting': 'web-only' }, 'Website-only controls', settings.webOnly)}
          <small>TO setup, tracking tournaments and the other settings leave Discord's picker and /help and only change here.
            /t-o pause, /help and everyone's own tracking stay.</small>`,
        ],
        [
          'Back online',
          markup`
          ${toggle({ 'data-setting': 'back-online' }, 'Back online', settings.backOnline !== false)}
          <small>Report downtime of 10 minutes or more, including on bot updates.</small>`,
        ],
      )}`,
  );
}

function channelRows({ snap }) {
  const { settings } = snap;
  const channels = snap.channels.filter(({ type }) => type === TEXT || type === ANNOUNCEMENT).map(({ id, name }) => [id, `#${name}`]);
  const scope = (setting, label, mainOnly) =>
    dropdown(
      { 'data-setting': setting, 'aria-label': label },
      [
        ['any', 'Any channel'],
        ['main', 'Main bot channel'],
      ],
      mainOnly ? 'main' : 'any',
    );
  const mainChannel = { 'data-picker': 'main-channel', 'aria-label': 'Main bot channel' };
  return [
    [
      'Main bot channel',
      'Commands, plus anything below set to Same as main channel',
      dropdown(mainChannel, snap.channelId ? channels : [['', 'Not picked yet'], ...channels], snap.channelId ?? ''),
    ],
    [
      'Smash helper mentions',
      markup`Where the helper answers @mentions. The main channel includes its threads. This does not change <code>/ask-me</code>.`,
      scope('mention-channel', 'Smash helper mentions', !settings.mentionsAnywhere),
    ],
    [
      'Bills and Sabres fan commands',
      markup`<code>/go-bills</code> and <code>/go-sabres</code>. Final scores still follow automatic posts.`,
      scope('sports-channel', 'Bills and Sabres fan commands', settings.sportsMainOnly),
    ],
    ...Object.entries(snap.channelAreas).map(([area, { label, about }]) => [
      label,
      about,
      dropdown(
        { 'data-picker': `area-channel ${area}`, 'aria-label': label },
        [['', 'Same as main channel'], ...channels],
        snap.areaChannels[area] ?? '',
      ),
    ]),
  ];
}

export const channels = (page) =>
  section(
    'Channels',
    'Choose where the bot posts and answers commands.',
    markup`
  ${table(['Area', 'What goes there', 'Channel'], channelRows(page))}
  ${actions(runButton('t-o channels', 'Use the main channel for automatic posts and stats', { same: 'all' }))}`,
  );

export function funLimits({ snap }) {
  const limit = ([key, { label, max }]) => [
    label,
    markup`<input${attributes({
      type: 'number',
      'data-field': key,
      'aria-label': label,
      min: 0,
      max,
      value: snap.settings.funLimits[key],
    })}>`,
  ];
  const model = { 'data-setting': 'fun-model', 'aria-label': 'Model for new fun posts' };
  return section(
    'Fun post limits',
    markup`So a busy channel can't be flooded with <code>/go-bills</code>, <code>/melee</code> and the rest.
      Someone who goes too fast is told privately. 0 turns a limit off.`,
    markup`
      ${facts(...Object.entries(snap.funLimits).map(limit))}
      ${facts([
        'Model for new fun posts',
        markup`
        ${dropdown(
          model,
          snap.funModels.map((name) => [name, name]),
          snap.funModel,
        )}
        <small>One setting for the whole bot. Posts already queued keep the model they were made with,
          so clear the queue to remake them.</small>`,
      ])}
      ${actions(
        actionButton('fun-limits', 'Save limits'),
        actionButton('clear-fun-queue', 'Clear the queue', {
          ask: 'Clear every fun post made ahead? They are thrown away and made again, which costs Claude answers.',
        }),
      )}`,
  );
}

export function autoPosts({ snap }) {
  const { settings } = snap;
  const weekly = (day, time) => `${DAYS[day]}s at ${time}, ${settings.timezone} time`;
  return section(
    'Auto-post settings',
    'How automatic posts look and when they go out.',
    markup`
    ${facts(
      ['Threads', snap.threadModes[settings.threads]],
      [
        'Set result colors',
        markup`
        ${toggle({ 'data-settings-switch': 'set_colors' }, 'Set result colors', settings.setColors)}
        <small>Green for a win, red for a loss, gold when two tracked players meet.</small>`,
      ],
      [
        'Tournament starting',
        markup`
        ${snap.startingLists[settings.startingList]}
        <small>Who the post 1 hour before a tracked tournament lists.
          It doesn't go out if that's over ${settings.startingMax} people.</small>`,
      ],
      ['Discord events', `${settings.eventLength} hours long when start.gg has no end time`],
      ['Weekly recap and standings', weekly(settings.recapDay, settings.recapTime)],
      ['Upcoming this week', weekly(settings.upcomingDay, settings.upcomingTime)],
      ['Registration reminders', snap.regReminderLabels[settings.regReminders]],
      ['Language', settings.language === 'es' ? 'Spanish' : 'English'],
    )}
    ${actions(openButton('t-o auto-posts', 'Change settings'), openButton('t-o schedule', 'Change schedule'))}`,
  );
}
