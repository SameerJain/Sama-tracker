import * as startgg from '../startgg/index.js';
import { t } from '../i18n/index.js';
import { state, save } from '../store.js';
import { countPost } from '../master/usage.js';
import { commandsOn, messageEnabled } from '../message-settings.js';
import { buttonRow, h2hButton } from '../commands/report-buttons.js';
import { linkedPlayer } from '../commands/people.js';
import { HOUR, secondsNow } from '../time.js';
import { editPost, mentionable, sendPinging, setIds, stillWatched, watchPost } from './posts.js';
import { currentChannel } from './shared.js';
import { tournamentPosts } from './threads.js';

// cards about a set that isn't over: stream alerts, match calls and next opponents. they ping whoever is in it and
// has that ping on in /notification-settings

// everyone with a ping on, as the start.gg account commands know them by: their connected profile, or the tracked
// player with their discord on start.gg. someone with neither has nothing to look up and waits for one
export function linkedTo(discordIds) {
  return discordIds.map((discordId) => ({ ...linkedPlayer(discordId), discordId })).filter((person) => person.playerId);
}

// doubles sides hold two player ids each, so all four land in the same message
export const playingIn = (set, people) => people.filter((person) => set.sides.some((side) => side.playerIds.includes(person.playerId)));

export const pingIds = (people) => [...new Set(people.map((person) => person.discordId).filter(mentionable))];

// a Head to head button about the first tracked player in the set, or fallback. finished sets don't get one, and
// neither does a server with stat lookups off. it answers only whoever pressed it, so the channel doesn't fill up with
// reports
export function h2hRow(set, fallback) {
  if (!commandsOn('stats')) return [];
  const player = Object.values(state.players).find((each) => set.sides.some((side) => side.playerIds.includes(each.playerId))) ?? fallback;
  return player ? buttonRow(h2hButton(set, player, { label: t('Head to head'), action: 'private' })) : [];
}

// one goes in the set's thread like set results, so it lands next to the bracket it's for. its button is saved so
// clearFinishedButtons can take it off later. about is who the button goes by when nobody tracked is in the set
export async function sendAlert(postChannel, set, ids, { text, card, about }) {
  const components = h2hRow(set, about);
  const sent = await sendPinging(tournamentPosts(set, postChannel), ids, text, card, { components });
  if (components.length) watchPost('buttons', sent, set, { at: secondsNow() });
  return sent;
}

// sends an alert the first time its key comes up, usually the set's id. after that it goes out again only to ping whoever
// turned their pings on since, while it's still watched. off isn't consumed, so a set that's still waiting when the
// posts come back on posts then. a bad send, or a card that won't build, leaves its set for the next check and doesn't
// hold up the rest
export async function alertOnce(postChannel, set, people, kind, { key = set.id, makeAlert, details }) {
  if (!messageEnabled(kind.type)) return;
  const ids = pingIds(people);
  const again = state[kind.posted].includes(key);
  const earlier = again ? stillWatched(kind.watched, kind.minutes).find((each) => (each.key ?? each.setId) === key) : null;
  const newIds = again ? ids.filter((id) => earlier && !earlier.discordIds.includes(id)) : ids;
  if (again && !newIds.length) return;
  try {
    const alert = makeAlert();
    const sent = await sendAlert(postChannel, set, newIds, alert);
    if (again) {
      earlier.discordIds.push(...newIds);
    } else {
      // text is the ping as it went out, so crossing it out uses the same words
      watchPost(kind.watched, sent, set, { ...details, discordIds: ids, text: alert.text });
      state[kind.posted].push(key);
      countPost(kind.type);
    }
    // saved per set so a crash can't post it again
    save();
  } catch (err) {
    console.error(`posting ${kind.name} for ${set.id} failed:`, err.message);
  }
}

// a Head to head button comes off when its set is over, or this long after the post if start.gg never says so
const BUTTON_KEPT_HOURS = 12;

// takes the Head to head button off match calls and stream alerts whose set is over, or got deleted,
// in one request for all of them. a post that's 12 hours old loses it without asking
export async function clearFinishedButtons(postChannel = currentChannel()) {
  const saved = state.buttons;
  if (!saved.length) return;
  const recent = saved.filter((each) => each.at > secondsNow() - BUTTON_KEPT_HOURS * HOUR);
  let states;
  try {
    states = recent.length ? await startgg.getSetStates(setIds(recent)) : new Map();
  } catch (err) {
    console.error('checking sets with buttons failed:', err.message);
    return;
  }
  const over = (each) => !recent.includes(each) || [3, null].includes(states.get(each.setId));

  for (const each of saved.filter(over)) {
    await editPost(postChannel, each, { components: [] })
      .catch((err) => console.error(`taking the button off message ${each.messageId} failed:`, err.message));
  }
  state.buttons = saved.filter((each) => !over(each));
  save();
}
