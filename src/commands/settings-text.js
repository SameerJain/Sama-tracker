import { postsChannelId } from '../store.js';
import {
  REG_REMINDER_LABELS, STANDINGS, STARTING_LISTS, SWITCHES, THREAD_MODES, WEEKDAYS, messageSettings,
} from '../message-settings.js';
import { LANGUAGES, language, t } from '../i18n/index.js';
import { onOff } from './shared.js';
import { escapeMarkdown } from '../format.js';

// what /t-o auto-posts, /t-o standings and /t-o schedule list

// EST or EDT when the zone has a short name for it, otherwise the zone id itself
function zoneLabel(timezone) {
  const label = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'short' })
    .formatToParts(new Date()).find((part) => part.type === 'timeZoneName')?.value;
  return label && /^[A-Z]{2,4}$/.test(label) ? label : timezone;
}

// Monday 09:00 EST
const postTime = (day, time, { timezone }) => `${t(WEEKDAYS[day])} ${time} ${zoneLabel(timezone)}`;

const weeklyLines = (settings) => [
  t('**Weekly recap**'),
  t`**Posts:** ${onOff(settings.recap)} · **Day and time:** ${postTime(settings.recapDay, settings.recapTime, settings)}`,
  '', t('**Upcoming this week**'),
  t`**Posts:** ${onOff(settings.upcoming)} · **Day and time:** ${postTime(settings.upcomingDay, settings.upcomingTime, settings)}`,
];

// The recap and standings share a schedule. Upcoming this week has its own.
function scheduleLines() {
  const settings = messageSettings();
  return [
    ...weeklyLines(settings),
    '', t('**Registration reminders**'),
    t`**When:** ${t(REG_REMINDER_LABELS[settings.regReminders])}`,
    t('-# Weekly standings use the recap time even when the recap is off. Turn them on with `/t-o standings`.'),
  ];
}

// Shown without options and after a change. lines, since the whole list with its
// footnotes runs past what one message holds, in spanish and in a multi-server build
function settingsLines(standings) {
  const settings = messageSettings();
  const lines = [standings ? t('**Standings**') : t('**Automatic posts**')];
  for (const [key, { label, about }] of Object.entries(SWITCHES)) {
    if (key === 'recap' || key === 'upcoming' || standings !== Object.hasOwn(STANDINGS, key)) continue;
    // what it posts after the switch, so two that sound alike read as different things
    lines.push(t`**${t(label)}:** ${onOff(settings[key])} · ${t(about)}`);
  }
  if (standings) {
    lines.push(t`**Weekly cards:** ${postTime(settings.recapDay, settings.recapTime, settings)}`,
      t('-# Use `/t-o schedule` to change the time and `/t-o saved-list add` to pick players.'));
    return lines;
  }
  lines.push(t('-# Use `/t-o standings` for tournament and weekly standings.'));
  lines.push(t`**Tournament starting lists:** ${t(STARTING_LISTS[settings.startingList])}, skipped past ${settings.startingMax} people`);
  const rules = [];
  if (settings.autoTrackNames.length) rules.push(t`names with ${settings.autoTrackNames.map(escapeMarkdown).join(', ')}`);
  if (settings.autoTrackPlayers) rules.push(t`${settings.autoTrackPlayers}+ tracked players registered`);
  lines.push(t`**Auto-track:** ${rules.length ? rules.join(' · ') : t('off')}`);
  lines.push(t`**Threads:** ${t(THREAD_MODES[settings.threads])}`);
  lines.push(t`**Event length:** ${settings.eventLength} hours`);
  lines.push(t`**Set result colors:** ${onOff(settings.setColors)}`);
  lines.push(t`**Language:** ${LANGUAGES[language()]}`);
  lines.push(postsChannelId() ? t`**Posts channel:** <#${postsChannelId()}>` : t('**Posts channel:** not set'));
  lines.push('', ...weeklyLines(settings),
    t('-# Every tracked tournament follows these. `auto_track` and `auto_track_players` track tournaments on their own, never ones with 128+ entrants.'),
    t('-# Stream alerts, match calls and next opponents still going on post when switched back on. Anything else missed while off stays skipped. Schedule changes apply to the next recap, weekly standings and Upcoming this week.'),
    t('-# `events` makes a Discord event for each upcoming tracked tournament, once each. Needs Create Events'),
    t('-# `threads` has three modes for set results, stream alerts, match calls and next opponents. Off posts them here, except a tracked tournament\'s, which always get a thread. One per tournament gives each tournament a thread, and one per event gives each event its own, like Genesis 11 · Ultimate Singles. Each thread pins its channel card until the tournament ends.'),
    t('-# `set_colors` paints set result cards green for a tracked win, red for a loss, gold when two tracked players meet and blue when nobody tracked played. Off leaves every card blue.'),
    t('-# `event_length` is how long a Discord event runs when start.gg has no end time. A major or regional with no end time still gets 12 hours.'),
    t('-# Bot replies and automatic posts use the posts channel and its threads. Settings work privately anywhere. Matchmaking can use another channel.'));
  return lines;
}

export { scheduleLines, settingsLines };
