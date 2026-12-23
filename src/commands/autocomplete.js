import { t } from '../i18n/index.js';
import { state } from '../store.js';
import { commandName, inGuild, paused, stopped, turnedOff } from './access.js';
import { savedTournamentChoices } from './local.js';
import { looksLikeProfile, nameMatches, pickable, recentPicks } from './people.js';
import { tournamentChoices } from './registration.js';
import { timezoneChoices } from './schedule.js';
import { slippiChoices } from './slippi.js';
import { socialChoices } from './socials.js';

// what discord lists under a box while someone types in it. it takes 25 at most

// these change what gets posted, so only tracked players can be picked. the rest are lookups, where linked people can be too
const TRACKED_ONLY = ['player-track remove', 'player-track posts', 'notification-settings', 't-o saved-list add', 't-o saved-list remove'];
// all means everyone tracked
const TAKES_ALL = ['tracked-upcoming', 'recent', 'player-track posts', 'notification-settings'];
// the stat commands, whose player boxes also take a start.gg profile link or ID for anyone, tracked or not
const TAKES_LINK = [
  'profile', 'stats', 'rivals', 'milestones', 'compare', 'wrapped', 'doubles', 'characters', 'progress', 'run', 'recent', 'tracked-upcoming', 'h2h',
  'predict', 'scout',
];
// a tournament link, or one the bot already knows. new is the ones /t-o tournament add can still track, tracked the ones it does,
// event is every tracked one plus the upcoming ones for /t-o tournament event
const TAKES_TOURNAMENT = {
  't-o tournament add': 'new',
  't-o tournament remove': 'tracked',
  't-o tournament posts': 'tracked',
  't-o tournament event': 'event',
  'who-registered': 'known',
  'registration-warn': 'known',
};

export const handleAutocomplete = (interaction) => inGuild(interaction, () => interaction.respond(choicesFor(interaction)));

function choicesFor(interaction) {
  const name = commandName(interaction);
  if (stopped(interaction) || paused(interaction, name) || turnedOff(interaction, name)) return [];
  const focused = interaction.options.getFocused();
  if (Object.hasOwn(TAKES_TOURNAMENT, name)) return tournamentChoices(focused, { only: TAKES_TOURNAMENT[name] });
  if (name === 'upsets') return savedTournamentChoices(focused);
  if (name === 'slippi remove' || name === 'slippi rank') return slippiChoices(focused, { anyCode: name === 'slippi rank' });
  if (name === 't-o schedule' && interaction.options.getFocused(true).name === 'timezone') return timezoneChoices(focused);
  if (name === 't-o socials remove') return socialChoices(focused);
  return playerChoices(interaction, name, focused);
}

// tracked players, then other players with Discord connected. only 25 fit, so tags that start with what's typed go
// first, and among those whoever this person picked lately. with nothing typed yet that's the whole list
function playerChoices(interaction, name, focused) {
  const everyone = TAKES_ALL.includes(name) && 'all'.startsWith(focused.toLowerCase()) ? [{ name: 'all', value: 'all' }] : [];
  const trackedOnly = TRACKED_ONLY.includes(name);
  const people = trackedOnly
    ? Object.values(state.players)
    : Object.values(pickable()).sort((a, b) => !state.players[a.userId] - !state.players[b.userId]);
  const recent = recentPicks(interaction.user.id);
  const recency = (player) => {
    const at = recent.indexOf(String(player.userId));
    return at === -1 ? recent.length : at;
  };
  const starts = (player) => nameMatches(player.tag, focused, { start: true });
  const matches = people.filter((player) => nameMatches(player.tag, focused))
    .sort((a, b) => starts(b) - starts(a) || recency(a) - recency(b))
    .map((player) => ({ name: state.players[player.userId] ? player.tag : t`${player.tag} (linked)`, value: String(player.userId) }));
  const choices = [...everyone, ...matches].slice(0, 25);
  if (choices.length) return choices;
  // an empty list looks broken, so say why. picking it gets the not found reply
  const why = nobodyListed(focused, { anyone: people.length > 0, takesLink: TAKES_LINK.includes(name), trackedOnly });
  return [{ name: why.slice(0, 100), value: focused.trim().slice(0, 100) || 'nobody' }];
}

// a stat command looks up anyone by a pasted start.gg link or ID, so there a pasted one gets offered as that instead
function nobodyListed(focused, { anyone, takesLink, trackedOnly }) {
  if (takesLink) {
    if (looksLikeProfile(focused)) return t`Look up ${focused.trim()} on start.gg`;
    return anyone
      ? t`Nobody tracked or linked matches "${focused}". Paste their start.gg profile link`
      : t('Nobody is tracked yet. Paste a start.gg profile link to look anyone up');
  }
  if (!anyone) return t('Nobody is tracked yet, /player-track add someone first');
  return trackedOnly ? t`Nobody tracked matches "${focused}"` : t`Nobody tracked or linked matches "${focused}", /player-track add them first`;
}
