import assert from 'node:assert/strict';
import test from 'node:test';
import { EmbedBuilder } from 'discord.js';
import '../helpers/bot.js';
import * as embeds from '../../src/embeds/index.js';
import { predict } from '../../src/stats/predict.js';
import { periodSummary } from '../../src/stats/reports.js';

// what the cards say in the cases that don't come up often, and what happens when something's wrong with the numbers

const DAY = 86400;
const now = 2_000_000_000;
const a = { playerId: 1, userId: 1, tag: 'Aye', slug: 'user/aye' };
const b = { playerId: 2, userId: 2, tag: 'Bee', slug: 'user/bee' };
const text = (cards) => cards.map((card) => JSON.stringify(card.toJSON())).join('\n');

let id = 0;
function set(me, them, won, { game = 'Ultimate', daysAgo = 10, mySeed = null, theirSeed = null } = {}) {
  id += 1;
  return {
    id: `s${id}`, completedAt: now - daysAgo * DAY, winnerId: won ? me : them, round: 'Winners round 1',
    event: { slug: `tournament/e${id}/event/singles`, videogame: { displayName: game }, tournament: { name: `e${id}` }, numEntrants: 32 },
    sides: [
      { id: me, name: me === 1 ? 'Aye' : me === 2 ? 'Bee' : `P${me}`, playerIds: [me], score: won ? 2 : 0, seed: mySeed },
      { id: them, name: them === 1 ? 'Aye' : them === 2 ? 'Bee' : `P${them}`, playerIds: [them], score: won ? 0 : 2, seed: theirSeed },
    ],
  };
}
const mirror = (sets) => sets.map((each) => ({ ...each, sides: [each.sides[1], each.sides[0]] }));

test('never having played in melee says so with the filters named', () => {
  const [card] = embeds.headToHead(a, b, [], { melee: true, filters: { since: 1000, sinceText: '2026-01-01' } });
  assert.match(text([card]), /They haven't played each other in Melee singles on start\.gg yet matching those filters\./);
});

test('the odds card names who leads when it\'s the second player, and their usual seeds with no shared bracket', () => {
  const meetings = [set(1, 2, false), set(1, 2, false), set(1, 2, true)];
  const [sizedA, sizedB] = [
    { seed: 2, placement: 3, event: { slug: 'tournament/x/event/s', tournament: { name: 'x' }, videogame: { displayName: 'Ultimate' }, numEntrants: 64, startAt: now - 20 * DAY } },
    { seed: 40, placement: 33, event: { slug: 'tournament/y/event/s', tournament: { name: 'y' }, videogame: { displayName: 'Ultimate' }, numEntrants: 64, startAt: now - 20 * DAY } },
  ];
  const odds = predict(a, b, meetings, mirror(meetings), { now, eventsA: [sizedA], eventsB: [sizedB] });
  const shown = text(embeds.prediction(a, b, odds, false));
  assert.match(shown, /Head-to-head:\*\* \*\*Bee\*\* leads 2-1/);
  assert.match(shown, /Usual seed:\*\* \*\*Aye\*\* top .* of their brackets · \*\*Bee\*\* top /);
});

test('your record against their toughest opponents counts your losses too', () => {
  const theirs = [set(2, 9, false), set(2, 9, false), set(2, 8, true)];
  const mine = [set(1, 9, false), set(1, 9, true), set(1, 9, false)];
  const shown = text(embeds.scoutReport(a, b, { mine, theirs, characterSets: [], events: [], odds: null, players: {} }));
  assert.match(shown, /you're 1-2 vs them/);
});

test('/progress says so when no bracket reported a size', () => {
  const played = [set(1, 2, true, { daysAgo: 5 })];
  const events = [{ seed: 1, placement: 1, event: { slug: 'tournament/z/event/s', tournament: { name: 'z' }, videogame: { displayName: 'Ultimate' }, numEntrants: 0, startAt: now - 5 * DAY } }];
  const summary = periodSummary(a, played, events, now - 30 * DAY, now);
  const periods = [{ since: now - 30 * DAY, until: now, summary }, { since: now - 60 * DAY, until: now - 30 * DAY, summary: periodSummary(a, [], [], now - 60 * DAY, now - 30 * DAY) }];
  assert.match(text(embeds.progress(a, periods)), /Placements:\*\* 1 event, no bracket sizes reported/);
});

test('slippi numbers that can\'t be read leave the report as it was', (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  const card = new EmbedBuilder().setTitle('Report');
  // a rating that isn't a number can't be printed
  const broken = { code: 'CREW#1', name: 'Crew', rank: 'Silver 1', rating: { toFixed() { throw new Error('not a rating'); } }, updates: 20, wins: 1, losses: 1, characters: [] };
  assert.deepEqual(embeds.withSlippi([card], [a], [broken]), [card]);
  assert.match(said.join('\n'), /adding slippi to a report failed/);
  assert.equal(card.data.fields, undefined);

  said.length = 0;
  const odd = new EmbedBuilder().setTitle('Characters');
  assert.equal(embeds.withRankedCharacters(odd, { code: 'CREW#1', characters: [{ get name() { throw new Error('no name'); }, games: 2 }] }), odd);
  assert.match(said.join('\n'), /adding slippi characters failed/);
  assert.equal(odd.data.fields, undefined);
});

test('compare adds how each did against the opponents they share', () => {
  const cards = embeds.compare([a, b], [[], []], [[set(1, 3, true)], [set(2, 3, false)]], { players: {}, filters: {}, now });
  const shared = cards[0].toJSON().fields.at(-1);
  assert.match(shared.name, /Against the 1 opponent they share/);
  assert.match(shared.value, /\*\*Aye\*\* 1-0/);
  assert.match(shared.value, /\*\*Bee\*\* 0-1/);
});

test('a set with no round leaves it off its card', () => {
  const played = { ...set(1, 2, true), round: null };
  for (const each of played.sides) each.characters = [];
  played.event.name = 'Singles';
  assert.match(embeds.setResult(played, {}).data.description, /^Singles\n/);
});

test('a full Tournament starting card has room for a stream added later, and leaves out one that can\'t fit', () => {
  const players = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [i + 1, { tag: `Player ${i}`, slug: `user/p${i}` }]));
  const entries = Object.keys(players).map((userId) => ({ userId, event: 'Singles', eventSlug: 'singles' }));
  const [card] = embeds.rollCall({ name: 'Big', slug: 'tournament/big', startAt: now, entries }, players);
  assert.ok(card.data.description.length > 3600);
  const later = embeds.withStreams(card.data, [{ name: 'somewhatlongstreamname', source: 'TWITCH' }]);
  assert.match(later.data.description, /somewhatlongstreamname/);
  const many = Array.from({ length: 20 }, (_, i) => ({ name: `stream${i}`, source: 'TWITCH' }));
  assert.equal(embeds.withStreams(card.data, many).data.description, card.data.description);
});
