// the big numbers on a page, in the numbers card and the box at the top, and the popups that say what each one counts
import { count, tiedNames } from '../../../src/format.js';
import { eventLinks, nightLink, underHeader } from '../links.mjs';
import { aboutCount, card, esc, PLAYER_COUNT_NOTE, tile } from '../page.mjs';
import { byStart, dstr } from '../../stats/dates.mjs';

const number = (value) => value.toLocaleString('en-US');
const small = (text) => `<small>${text}</small>`;

// how the whole breaks down, each part only what the ones before it didn't have. only the view counting several folders
// has parts to add up
function addsUp({ whole }, key) {
  if (!whole) return '';
  const [first, ...rest] = whole.parts;
  return ` ${number(first[key])} from ${first.label}, ${rest.map((part) => `${number(part[key])} more from ${part.label}`).join(' and ')}.`;
}

const sumTable = (heading, rows) => {
  const cells = rows.map(([label, value], i) =>
    `<tr${i === rows.length - 1 ? ' class="sumtotal"' : ''}><td>${esc(label)}</td><td>${value}</td></tr>`);
  return `<b>${heading}</b><table class="sumlist">${cells.join('')}</table>`;
};

// the sums behind the player count, so anyone can see how it gets there
function playerSums({ sums, whole }) {
  const total = ['Unique lifetime players', aboutCount(sums.total)];
  const games = sums.byGame.map(({ game, people, adds }, i) => [
    i ? `+ ${game}, ${people - adds} of its ${people} already counted` : game, number(adds),
  ]);
  const folders = whole?.parts.map(({ label, uniqueEntrants }, i) => [
    i ? `+ ${label}` : label[0].toUpperCase() + label.slice(1), number(uniqueEntrants),
  ]);
  return [
    ...(games.length > 1 ? [sumTable('By game', [...games, total])] : []),
    ...(folders ? [sumTable('By where they played', [...folders, total])] : []),
    sumTable('From start.gg ids to people', [
      ['Player ids on the saved lists', number(sums.ids)],
      ['− extra accounts of the same person', number(sums.sameAccount)],
      ['− guests typed in under a name already counted', number(sums.guessedGuests)],
      ...(sums.dqOnly ? [['− signed up but only ever got DQed', number(sums.dqOnly)]] : []),
      total,
    ]),
    small(`${number(sums.withAccount)} have a start.gg account and ${number(sums.total - sums.withAccount)} were only ever typed in `
      + 'as guests.'),
  ];
}

// the popups behind the three numbers every page has
function addTotalPopups(page) {
  const { whole, counted, shown, countedNights, everyone, people, resultLink, opens, addPopup } = page;
  const wholeNote = (text, key) => whole && { items: [small(`${text}${addsUp(page, key)}`)] };
  addPopup('metric:events', {
    title: count(shown.nights, 'event'), links: eventLinks(countedNights),
    ...wholeNote('Two tournaments on one date are one event.', 'nights'),
  });
  addPopup('metric:players', {
    title: `Unique lifetime players · ${aboutCount(shown.uniqueEntrants)}`,
    items: [
      small(`${esc(PLAYER_COUNT_NOTE)}${whole ? " A person counts once, whichever pages they're on." : ''}`),
      ...playerSums(page), '<b>Everyone</b>',
      ...everyone.map(({ id, tag, events }) =>
        `${people.personLink(id, tag)} · ${opens(`${whole ? 'all-e' : 'e'}:${id}`, count(events, 'event'))}`),
    ],
  });
  // every set saved at these nights in any game, singles and doubles alike, so a doubles night moves the number too. a
  // bracket with nobody in it has no sets to open, and no page either
  const withSets = [...counted.charRows.filter((row) => row.sets.length), ...counted.brackets.filter((row) => row.recordedSets)];
  addPopup('metric:sets', {
    title: `${number(shown.sets)} completed sets · source brackets`, links: withSets.map((row) => resultLink(row)),
    ...wholeNote("Completed sets saved from singles and doubles brackets. A DQ was never played, so it isn't counted. "
      + 'A side bracket with no saved sets adds none.', 'sets'),
  });
}

const totalTiles = ({ shown }) => ({
  events: ['Events', shown.nights, 'metric:events'],
  players: ['Unique lifetime players', aboutCount(shown.uniqueEntrants), 'metric:players'],
  sets: ['Sets', number(shown.sets), 'metric:sets'],
});
const tiles = (list) => list.map((each) => tile(...each)).join('');

const hasNumbersCard = ({ view }) => Boolean(view?.numbers || view?.totals);

// how long the series has been at it, on the view that has all of it
export function numbersCard(page) {
  if (!hasNumbersCard(page)) return null;
  const { cfg, period, whole, counted, shown, countedNights, mainNights, resultLink, opensNew, addPopup } = page;
  const [first] = countedNights;
  const started = dstr(first.startAt).slice(0, 4);
  const years = Map.groupBy(countedNights, (t) => period.label(period.of(t.startAt)));
  const bracketLinks = new Map((whole ? countedNights : mainNights).flatMap((t) => (t.events ?? []).map((event) => [
    event.id, nightLink({ name: `${t.name} · ${event.name}`, startAt: event.startAt ?? t.startAt, slug: event.slug ?? t.slug }),
  ])));
  const ran = [...new Map(counted.brackets.map((bracket) => [bracket.eventId, bracket])).values()].sort(byStart);
  addPopup('numbers:brackets', {
    title: `${number(shown.brackets)} brackets run`,
    items: [small('Each game or format at an event is its own bracket, so brackets pass events. One with fewer than 2 entrants never '
      + `ran and isn't counted. A bracket counts once, however many pages show it.${addsUp(page, 'brackets')}`)],
    links: ran.map((bracket) => bracketLinks.get(bracket.eventId) ?? resultLink(bracket)),
  });
  addPopup('numbers:games', {
    title: `${number(shown.games)} games played`,
    items: [small('Games from the set scores in saved singles brackets. A set with no reported score adds none, '
      + `and doubles brackets save no game scores.${addsUp(page, 'games')}`)],
    links: counted.charRows.filter((row) => row.gamesPlayed).sort(byStart).map((row) => resultLink(row)),
  });
  const yearsWord = cfg.academic ? 'school year' : 'year';
  addPopup('numbers:years', {
    title: count(years.size, yearsWord),
    items: [
      ...(cfg.academic ? [small('A school year starts in August. June and July count toward the year just ended.')] : []),
      ...[...years].map(([year, nights]) => `${year} · ${count(eventLinks(nights).length, 'event')}`),
    ],
  });
  addPopup('numbers:since', { title: `Running since ${started}`, items: [small(esc(cfg.sinceNote))], links: [nightLink(first)] });
  const { events, players, sets } = totalTiles(page);
  const list = [
    ['Events held', ...events.slice(1)], ['Brackets run', number(shown.brackets), 'numbers:brackets'], ['Sets played', ...sets.slice(1)],
    ['Games played', number(shown.games), 'numbers:games'], players,
    [cfg.academic ? 'School years' : 'Years', years.size, 'numbers:years'], ['Running since', started, 'numbers:since'],
  ];
  return {
    id: 'numbers', label: 'By the numbers',
    html: card('numbers', `${esc(cfg.short)} by the numbers`,
      `<div class="viewtiles numbertiles">${tiles(list)}</div><p>${small(esc(cfg.numbersNote))}</p>`),
  };
}

const span = (nights) => `${dstr(nights[0].startAt).slice(0, 7)} to ${dstr(nights.at(-1).startAt).slice(0, 7)}`;
const tiedWins = (leaders) => (leaders.length ? `${tiedNames(leaders.map((player) => player.tag))} (${leaders[0].wins})` : '—');

// the tiles in the box at the top of a page
export function topTiles(page) {
  const { nasb, tournaments, countedNights, biggest, biggestInPerson, topWinners, popups, addPopup } = page;
  if (nasb) return nasbTiles(page);
  addTotalPopups(page);
  // tied, the tile's popup has all of them, each over their own wins
  if (topWinners.length > 1) addPopup('metric:wins', {
    title: `${count(topWinners.length, 'player')} tied · ${count(topWinners[0].wins, 'win')} each`,
    links: topWinners.flatMap(({ id, tag }) => popups[`p1:${id}`].links.map(underHeader(tag))),
  });
  const wins = topWinners.length === 1 ? `p1:${topWinners[0].id}` : 'metric:wins';
  const played = (nights) => tournaments.filter((t) => nights.some((night) => night.date === dstr(t.startAt))).map(nightLink);
  addPopup('metric:attendance', { title: `Largest Attendance · ${biggest[0].attendees}`, links: played(biggest) });
  if (biggestInPerson.length) {
    addPopup('metric:inperson', { title: `Largest in person · ${biggestInPerson[0].attendees}`, links: played(biggestInPerson) });
  }
  return tiles([
    // the numbers card right above already says these three, on the view that has one
    ...(hasNumbersCard(page) ? [] : Object.values(totalTiles(page))),
    ['Most wins', tiedWins(topWinners), topWinners.length ? wins : 'metric:events'],
    ['Largest Attendance', biggest[0].attendees, 'metric:attendance'],
    ...(biggestInPerson.length ? [['Largest in person', biggestInPerson[0].attendees, 'metric:inperson']] : []),
    ['Dates', span(countedNights), 'metric:events'],
  ]);
}

// the NASB page has its own numbers: the night's other brackets say nothing about it
function nasbTiles({ nasb: { played, board, entries, leaders, biggest }, addPopup }) {
  const bracketLink = (row) => nightLink({ name: row.eventName, startAt: row.startAt, slug: row.eventSlug });
  const wins = count(leaders[0].wins, 'NASB win');
  addPopup('nasb:brackets', { title: `${count(played.length, 'NASB bracket')} played`, links: played.map(bracketLink) });
  addPopup('nasb:players', {
    title: `Unique players · ${aboutCount(board.length)}`,
    items: [
      small(`${esc(PLAYER_COUNT_NOTE)} Only brackets with saved results name their players.`),
      ...board.map(({ tag, brackets }) => `${esc(tag)} · ${count(brackets, 'bracket')} with results saved`),
    ],
  });
  addPopup('nasb:wins', leaders.length === 1
    ? { title: `${leaders[0].tag} · ${wins}`, links: leaders[0].won.map(bracketLink) }
    : {
      title: `${count(leaders.length, 'player')} tied · ${wins} each`,
      links: leaders.flatMap(({ tag, won }) => won.map(bracketLink).map(underHeader(tag))),
    });
  addPopup('nasb:biggest', { title: `Biggest bracket · ${biggest[0].entrants} entrants`, links: biggest.map(bracketLink) });
  return tiles([
    ['Brackets played', played.length, 'nasb:brackets'], ['Unique players', aboutCount(board.length), 'nasb:players'],
    ['Entries', entries, 'nasb:brackets'], ['Most wins', tiedWins(leaders), 'nasb:wins'],
    ['Biggest bracket', biggest[0].entrants, 'nasb:biggest'], ['Dates', span(played), 'nasb:brackets'],
  ]);
}
