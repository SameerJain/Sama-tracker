import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { state } from '../store.js';
import { ROLL_CALL_MIN_PLAYERS, crewOf, endTime } from '../tracker/index.js';
import { secondsNow } from '../time.js';
import { playerOrAll } from './people.js';
import { sendEmbeds } from './replies.js';

// /tracked-upcoming, and the tournaments one player is registered for

// Melee and Ultimate only, both unless game: picks one
const GAMES = { ult: [startgg.ULTIMATE], melee: [startgg.MELEE] };
const BOTH_GAMES = [startgg.ULTIMATE, startgg.MELEE];

// a tournament with only those games' events, or null when it has none. one saved before its events carried a
// game keeps showing whole, so nothing vanishes just because a refresh hasn't reached it yet
function scopedToGame(tournament, games) {
  const events = tournament.events ?? [];
  const known = events.filter((event) => event.videogame?.id);
  if (!known.length) return tournament;
  const wanted = new Set(known.filter((event) => games.includes(startgg.namedGame(event).videogame.id)).map((event) => String(event.id)));
  if (!wanted.size) return null;
  return {
    ...tournament,
    events: events.filter((event) => wanted.has(String(event.id))),
    entries: (tournament.entries ?? []).filter((entry) => wanted.has(String(entry.eventId))),
  };
}

// tracked tournaments with whoever from the crew is going, and any other one 3 or more tracked players are in
async function upcoming(interaction) {
  const choice = await playerOrAll(interaction);
  if (!choice) return null;
  const everyone = choice === 'all';
  const games = GAMES[interaction.options.getString('game')] ?? BOTH_GAMES;
  if (!everyone && !state.players[choice.userId]) {
    // only tracked players' tournaments are saved, so someone else's come straight from start.gg
    if (!interaction.deferred) await interaction.deferReply();
    return sendEmbeds(interaction, embeds.upcoming(await registeredFor(choice, { games }), { [choice.userId]: choice }, choice.tag));
  }

  const now = secondsNow();
  const tournaments = [];
  const people = { ...state.players };
  for (const saved of Object.values(state.tournaments)) {
    if (saved.archivedAt || saved.resultsPosted || !saved.startAt || now > endTime(saved)) continue;
    const tournament = scopedToGame(saved, games);
    if (!tournament) continue;
    // otherwise only where the crew shows up, the same 3 as a roll call
    const going = new Set(tournament.entries.map((entry) => entry.userId).filter((id) => state.players[id]));
    if (!tournament.tracked && going.size < ROLL_CALL_MIN_PLAYERS) continue;

    const crew = crewOf(tournament);
    const entries = tournament.entries.filter(({ userId }) => crew[userId] && (everyone || String(userId) === String(choice.userId)));
    // a tracked one shows for everyone even before anyone registers
    if (!entries.length && !(tournament.tracked && everyone)) continue;
    tournaments.push({ ...tournament, entries });
    Object.assign(people, crew);
  }
  tournaments.sort((a, b) => a.startAt - b.startAt);
  return sendEmbeds(interaction, embeds.upcoming(tournaments, people, everyone ? 'everyone' : choice.tag, { minimum: ROLL_CALL_MIN_PLAYERS }));
}

// the upcoming tournaments they're in, soonest first
async function registeredFor(player, { games = BOTH_GAMES, limit = Infinity } = {}) {
  const [[, found]] = await startgg.getUpcomingTournaments([player.userId]);
  const tournaments = [];
  for (const { id } of found.toSorted((a, b) => a.startAt - b.startAt).slice(0, limit)) {
    const fetched = await startgg.getTournament(id, [player.userId]);
    const tournament = fetched && scopedToGame(fetched, games);
    // no entries means they only admin it, or none of theirs is the game picked
    if (tournament?.entries.length && secondsNow() <= endTime(tournament)) tournaments.push(tournament);
  }
  return tournaments.sort((a, b) => a.startAt - b.startAt);
}

export { upcoming, registeredFor };
