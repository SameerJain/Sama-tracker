import { DAYS } from '../changes.js';
import { attributes, markup } from '../markup.js';
import { WRAPPED_DATES, outOfSeason, can } from '../page.js';
import { actionButton, actions, button, commandLink, dropdown, facts, runButton, section, table, toggle } from '../parts.js';

// discord's numbers for the channels a post can go in
const TEXT = 0;
const ANNOUNCEMENT = 5;

// a group the bot's owner hasn't opened to this server, or /wrapped outside its season, can't run there whatever its switch says
const notOpen = (page, group) => outOfSeason(page, group) || (page.snap.aiGroups.includes(group) && !page.snap.allowed.ai);

// the server's switch still saves, and counts again once the owner is done
const OFF_EVERYWHERE = markup`<small class="warn">Off in every server for now, by the bot's owner.</small>`;

function lockedBecause(page, group) {
  if (outOfSeason(page, group)) return WRAPPED_DATES;
  if (notOpen(page, group)) {
    return page.me.viewer.owner
      ? markup`Not open to this server yet. Turn on AI answers for it under <a href="/admin/servers">Servers</a>.`
      : 'Not open to this server yet. Ask in the support server.';
  }
  return group === 'setup' && page.snap.level === 'to' && 'Only someone with Manage Server can switch this one.';
}

function commandCell(page, group) {
  const { groups, settings } = page.snap;
  const { label, commands } = groups[group];
  const why = lockedBecause(page, group);
  // the Apps menu ones have capitals and no slash
  const shown = (name) => (/[A-Z]/.test(name) ? name : markup`<code>/${name}</code>`);
  return markup`
    ${toggle({ 'data-group-switch': group, disabled: Boolean(why) }, label, !settings.commandsOff.includes(group) && !notOpen(page, group))}
    ${commands.map((name) => markup` ${shown(name)}`)}
    ${why && markup`<small>${why}</small>`}
    ${page.snap.offEverywhere.commands?.includes(group) && OFF_EVERYWHERE}`;
}

const postCell = ({ snap }, post) => markup`
  ${toggle({ 'data-settings-switch': post }, snap.switches[post], snap.settings[post])} ${snap.switches[post]}
  <small>${snap.about[post]}</small>
  ${snap.offEverywhere.posts?.includes(post) && OFF_EVERYWHERE}`;

// many switches at once. Trial Mode is for the bot's owner to show it off with
export const presets = (page) =>
  can(page, 'apply-preset') &&
  section(
    'Start from a preset',
    'Sets many switches at once. You see what changes before it saves.',
    markup`
      ${actions(
        button('Little server', { 'data-preset': 'little' }),
        button('Big server', { 'data-preset': 'big' }),
        can(page, 'fun-limits') && button('Trial Mode', { 'data-preset': 'trial' }),
      )}
      <div data-preset-details aria-live="polite"></div>`,
  );

// one row per feature: its commands with their /t-o feature-select switch, and its automatic posts with their
// /t-o auto-posts and /t-o standings switches. a post's switch is also the default for every tracked tournament
export function features(page) {
  const listed = (isLocal) => {
    const rows = page.snap.features
      .filter(({ local = false }) => local === isLocal)
      .map(({ label, group, posts = [] }) => [label, group && commandCell(page, group), posts.map((post) => postCell(page, post))]);
    return table(['Feature', 'Commands', 'Automatic posts'], rows);
  };
  return markup`
    ${section(
      'What it does here',
      'Switches save as soon as you flip them. Turning commands off hides them in Discord, and nothing you saved is lost.',
      listed(false),
    )}
    ${section('Buffalo extras', 'Made for Buffalo, New York, where the bot started. Leave them off anywhere else.', listed(true))}`;
}

// who sees the bot's answers, and what it leaves to this website
export function replies(page) {
  const { settings, statReplyModes } = page.snap;
  const statAnswers = { 'data-picker': 'stat-replies', 'aria-label': 'Who sees stat answers' };
  const help = { 'data-setting': 'help-replies', 'aria-label': 'Who sees /help' };
  return section(
    'Answers',
    'Who sees what the bot says in Discord.',
    facts(
      [
        'Who sees stat answers',
        markup`
          ${dropdown(statAnswers, Object.entries(statReplyModes), settings.statReplies)}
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
      can(page, 'web-only') && [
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
    ),
  );
}

function channelRows(page) {
  const { snap } = page;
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
  const mentionsIn = settings.mentionsAnywhere ? 'Any channel' : 'Main bot channel';
  return [
    [
      'Main bot channel',
      'Commands, plus anything below set to Same as main channel',
      dropdown(mainChannel, snap.channelId ? channels : [['', 'Not picked yet'], ...channels], snap.channelId ?? ''),
    ],
    [
      'Smash helper mentions',
      markup`Where the helper answers @mentions. The main channel includes its threads. This does not change <code>/ask-me</code>.`,
      can(page, 'mention-channel') ? scope('mention-channel', 'Smash helper mentions', !settings.mentionsAnywhere) : mentionsIn,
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

export function funLimits(page) {
  const { funLimits: limits, settings } = page.snap;
  const limit = ([key, { label, max }]) => [
    label,
    markup`<input${attributes({ type: 'number', 'data-field': key, 'aria-label': label, min: 0, max, value: settings.funLimits[key] })}>`,
  ];
  return (
    can(page, 'fun-limits') &&
    section(
      'Fun post limits',
      markup`So a busy channel can't be flooded with <code>/go-bills</code>, <code>/melee</code> and the rest.
      Someone who goes too fast is told privately. 0 turns a limit off.`,
      markup`
      ${facts(...Object.entries(limits).map(limit))}
      ${actions(actionButton('fun-limits', 'Save limits'))}`,
    )
  );
}

export function autoPosts(page) {
  const { snap } = page;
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
    ${actions(commandLink(page, 't-o auto-posts', 'Change settings'), commandLink(page, 't-o schedule', 'Change schedule'))}`,
  );
}
