// Wrapped: a small recap of one year, at the top of a page for the year ending and in an archive at the bottom for all of them.
// both only show from december 16 through january 10
import { count, tiedNames, topOf, topWithTies } from '../../../src/format.js';
import { DAY, secondsNow } from '../../../src/time.js';
import { attendanceRanking, retentionLists } from '../../stats/attendance.mjs';
import { charStats, NOT_CHARACTERS } from '../../stats/characters.mjs';
import { yearOf } from '../../stats/dates.mjs';
import { headToHead } from '../../stats/head-to-head.mjs';
import { streaksFromStandings, winnersFromStandings } from '../../stats/winners.mjs';
import { eventLinks } from '../links.mjs';
import { aboutCount, card, charHead, dateHtml, esc, startggLink, tile } from '../page.mjs';
import { optionsOf } from '../view-box.mjs';

// a year with less than this gets no recap, since a couple of events would decide all of it
const MIN_EVENTS = 8;
const MIN_SETS = 100;
// hardly anyone reports characters for some games, and a handful of games can't pick one for a whole year
const MIN_CHARACTER_GAMES = 100;

const MONTH_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });

// a page built through january 10 still wraps the year before
const wrappedYear = () => yearOf(secondsNow() - 10 * DAY);

// december 16 through january 10 in Buffalo, which is 5 hours behind utc all that time. the page goes by the reader's own
// clock, since it can be days old
export function inSeason(html, year = wrappedYear()) {
  const midnight = (...date) => Date.UTC(...date, 5) / 1000;
  return `<div class="seasonal" hidden data-from="${midnight(year, 11, 16)}" data-until="${midnight(year + 1, 0, 11)}">${html}</div>`;
}

// how many sets each player played, from every pair's record
function setsPlayed(pairs) {
  const players = Map.groupBy(pairs.flatMap(({ a, b, sets }) => [{ ...a, sets }, { ...b, sets }]), ({ id }) => id);
  return [...players.values()].map((records) => ({ ...records[0], sets: records.reduce((sum, { sets }) => sum + sets, 0) }))
    .sort((a, b) => b.sets - a.sets);
}

function awardsOf(page, { brackets, games, pairs, regulars, nights, newcomers }) {
  const { game, tagOf, personLink } = page;
  const person = { name: ({ id, tag }) => tagOf(id, tag), link: ({ id, tag }) => personLink(id, tag) };
  const results = winnersFromStandings(brackets);
  const characters = charStats(games).filter(({ name }) => !NOT_CHARACTERS.has(name));
  const reported = characters.reduce((sum, character) => sum + character.games, 0) / 2;
  return [
    { label: 'Champion', rows: results, by: 'wins', unit: ['win'], ...person },
    { label: 'Most events', rows: regulars, by: 'events', unit: ['event'], ...person },
    {
      label: 'Best newcomer', by: 'top8', unit: ['top 8'], ...person,
      rows: results.filter(({ id }) => newcomers.has(id)).sort((a, b) => b.top8 - a.top8),
    },
    {
      label: 'Biggest rivalry', rows: pairs, by: 'sets', unit: ['set'],
      name: ({ a, b }) => `${tagOf(a.id, a.tag)} vs. ${tagOf(b.id, b.tag)}`,
      link: ({ a, b, aSets, bSets }) => `${personLink(a.id, a.tag)} ${aSets}–${bSets} ${personLink(b.id, b.tag)}`,
    },
    {
      label: 'Top character', rows: reported >= MIN_CHARACTER_GAMES ? characters : [], by: 'games', unit: ['game'],
      name: ({ name }) => name, link: ({ name }) => `${esc(name)}${charHead(game, name)}`,
    },
    { label: 'Most sets played', rows: setsPlayed(pairs), by: 'sets', unit: ['set'], ...person },
    {
      label: 'Longest win streak', rows: streaksFromStandings(brackets).map((run) => ({ ...run, id: run.pid })), by: 'n',
      unit: ['win'], ...person,
    },
    {
      label: 'Biggest event', rows: nights.toSorted((a, b) => b.attendees - a.attendees), by: 'attendees', unit: ['person', 'people'],
      name: ({ startAt }) => MONTH_DAY.format(startAt * 1000),
      link: ({ slug, name, startAt }) => `${startggLink(slug, name)} <small>${dateHtml(startAt)}</small>`,
    },
  ];
}

// who came out on top, over a list of the ten that came closest
function awardTile({ label, rows, by, unit, name, link }, year, addPopup) {
  const valueOf = (row) => row[by];
  const amount = (row) => count(valueOf(row), ...unit);
  const counted = rows.filter(valueOf);
  if (!counted.length) return '';
  const leaders = topOf(counted, valueOf);
  const key = `wr:${year}:${label}`;
  addPopup(key, {
    title: `${label} · ${year}`,
    items: topWithTies(counted, 10, valueOf).map((row) => `${link(row)} · ${amount(row)}`),
  });
  // one player can have the longest streak twice
  return tile(label, `${tiedNames([...new Set(leaders.map(name))])} (${amount(leaders[0])})`, key);
}

function yearInNumbers(page, { year, avgAtt }, { nights, regulars, newcomers, sets }) {
  const { game, calendarYears, tournaments, resultLink, personLink, opensNew, opensPeople } = page;
  const opens = (what, value, popup) => opensNew(`wr:${year}:${what}`, value, { title: `${value} · ${year}`, ...popup });
  const before = calendarYears.find(({ key }) => key === String(year - 1))?.avgAtt;
  const change = avgAtt - before;
  const compared = change ? `${Math.abs(change)} ${change > 0 ? 'more' : 'fewer'} than` : 'the same as';
  const firstTimers = count(newcomers.size, 'first-timer');
  const facts = [
    opens('events', count(nights.length, 'event'), { links: eventLinks(tournaments.filter((t) => yearOf(t.startAt) === year)) }),
    opens('players', `${aboutCount(regulars.length)} players`, {
      items: regulars.map(({ id, tag, events }) => `${personLink(id, tag)} · ${count(events, 'event')}`),
    }),
    // everyone was new the first year
    ...(newcomers.size ? [opensPeople(`wr:${year}:new`, firstTimers, `${firstTimers} · ${year}`, [...newcomers])] : []),
    opens('sets', `${sets.count.toLocaleString('en-US')} ${game} sets`, { links: sets.rows.map((row) => resultLink(row)) }),
  ];
  return `<p>${facts.join(' · ')} · ${avgAtt} people per event${before ? `, ${compared} ${year - 1}` : ''}</p>`;
}

// each year with enough to say, newest first. the one-offs and NASB pages have too little for any
export function wrapUp(page) {
  const { slim, calendarYears, nights, attendanceRows, startAtOf, mainStandings, charRows, addPopup } = page;
  if (slim) return [];
  const [, ...later] = retentionLists(attendanceRows, startAtOf, yearOf);
  return calendarYears.map((row) => {
    const year = Number(row.key);
    const during = (rows) => rows.filter(({ startAt }) => yearOf(startAt) === year);
    const setRows = during(charRows).filter(({ sets }) => sets.length);
    const pairs = headToHead(setRows.flatMap(({ sets }) => sets));
    const sets = { rows: setRows, count: pairs.reduce((sum, pair) => sum + pair.sets, 0) };
    const own = {
      sets, pairs, nights: during(nights), brackets: during(mainStandings), games: setRows.flatMap(({ games }) => games),
      regulars: attendanceRanking(attendanceRows.filter((each) => yearOf(startAtOf(each)) === year)),
      newcomers: new Set(later.find(({ period }) => period === year)?.new),
    };
    if (own.nights.length < MIN_EVENTS || sets.count < MIN_SETS) return null;
    const tiles = awardsOf(page, own).map((award) => awardTile(award, year, addPopup)).join('');
    return { year, html: `${yearInNumbers(page, { year, avgAtt: row.avgAtt }, own)}<div class="viewtiles">${tiles}</div>` };
  }).filter(Boolean).reverse();
}

export function thisYearCard(page) {
  const year = wrappedYear();
  const wrapped = page.wrapped.find((each) => each.year === year);
  if (!wrapped) return '';
  const viewing = optionsOf(page).map(({ chosen }) => chosen).join(' · ');
  return inSeason(card(null, `${esc(page.cfg.short)} ${year} Wrapped <small>${esc(viewing)}</small>`, wrapped.html), year);
}

export const archiveCard = ({ wrapped }) => wrapped.length > 0 && {
  id: 'wrapped', label: 'Every year wrapped',
  html: card('wrapped', 'Every year wrapped', wrapped.map(({ year, html }) => `<h3>${year}</h3>${html}`).join('')),
};
