// the lists behind a page's numbers. each one has a key, and a button carrying that key opens it
import { count, ordinal } from '../../src/format.js';
import { wilson } from '../stats/characters.mjs';
import { dstr } from '../stats/dates.mjs';
import { entrantIds, inTop8, standingId } from '../stats/entrants.mjs';
import { esc } from './page.mjs';
import { nightLink } from './links.mjs';

// the results in some brackets by player, as { placement, link }
function resultsBy(rows, resultLink) {
  const results = new Map();
  for (const row of rows) for (const standing of row.standings.filter(inTop8)) {
    const id = standingId(standing);
    results.set(id, [...(results.get(id) ?? []), { placement: standing.placement, link: resultLink(row, standing.placement) }]);
  }
  return results;
}

function placementPopups({ mainStandings, resultLink, tagOf }) {
  const popups = {};
  for (const [id, results] of resultsBy(mainStandings, resultLink)) {
    const places = Map.groupBy(results.toSorted((a, b) => a.placement - b.placement), (result) => result.placement);
    for (const [place, placed] of places) {
      const links = placed.map((result) => result.link);
      popups[`p${place}:${id}`] = { title: `${tagOf(id)} · ${ordinal(place)} · ${count(links.length, 'result')}`, links };
    }
    const links = [...places.values()].flat().map((result) => result.link);
    popups[`top8:${id}`] = { title: `${tagOf(id)} · ${count(links.length, 'top 8')}`, links };
  }
  return popups;
}

// every event each person came to
function enteredPopups(prefix, people, rows, nightOf) {
  const entries = rows.flatMap((row) => [...entrantIds(row).keys()].map((id) => ({ id, link: nightLink(nightOf(row)) })));
  const links = Map.groupBy(entries, ({ id }) => id);
  return Object.fromEntries(people.map(({ id, tag, events }) => [
    `${prefix}:${id}`, { title: `${tag} · entered ${count(events, 'event')}`, links: links.get(id).map(({ link }) => link) },
  ]));
}

// a character's popup carries its sample: games, players, wins, winrate and the 95% range
function characterPopups({ characters, charRows, playersOf, people, tagOf, resultLink }) {
  const pickedBy = new Map(characters.map(({ name }) => [name, new Map()]));
  const pickedAt = new Map(characters.map(({ name }) => [name, new Map()]));
  for (const row of charRows) for (const game of row.games.filter(({ wChar, lChar }) => wChar && lChar)) {
    for (const [name, players] of [[game.wChar, game.wPlayers], [game.lChar, game.lPlayers]]) {
      for (const { id, tag } of players) pickedBy.get(name).set(String(id), tagOf(id, tag));
      pickedAt.get(name).set(row.eventId, resultLink(row));
    }
  }
  const percent = (share) => (share * 100).toFixed(1);
  return Object.fromEntries(characters.map(({ name, games, wins, winrate }) => {
    const { low, high } = wilson(wins, games);
    const players = [...pickedBy.get(name)].sort(([, a], [, b]) => a.localeCompare(b));
    const brackets = [...pickedAt.get(name).values()].map((link) => `<a href="${esc(link.u)}">${link.n}</a>`);
    return [`c:${name}`, {
      title: `${name} · ${games} games`,
      items: [
        `${wins} game wins · ${percent(winrate)}% winrate (95% ${percent(low)}–${percent(high)}%)`,
        `${playersOf[name] ?? 0} players played them`,
        ...players.map(([id, tag]) => people.personLink(id, tag)),
      ],
      html: `<p>${brackets.join(' · ')}</p>`,
    }];
  }));
}

export function popupsFor(page) {
  const { whole, counted, everyone, entered, attendanceRows, nightOf, resultLink, tagOf, people } = page;
  const popups = {
    ...placementPopups(page),
    ...enteredPopups('e', entered, attendanceRows, nightOf),
    // the view counting all of it has people its cards don't, so it keeps its own list of each one's events
    ...(whole && enteredPopups('all-e', everyone, counted.rows, nightOf)),
    ...characterPopups(page),
  };
  // a value that opens its popup, or just the value when there's nothing behind it
  const opens = (key, value) => (popups[key]
    ? `<button type="button" class="sourcecell clickable" data-k="${esc(key)}">${esc(value)}</button>` : esc(value));
  const addPopup = (key, popup) => { popups[key] = popup; };
  const opensNew = (key, value, popup) => {
    addPopup(key, popup);
    return opens(key, value);
  };

  const eventsOf = new Map(entered.map(({ id, events }) => [id, events]));
  const nameOf = (id) => (id.startsWith('name:') ? id.slice(5) : String(tagOf(id)));
  const personLink = (id, tag) => people.personLink(id, tagOf(id, tag));
  // a number that stands for a list of people opens it, most events first. names only, since these add up across a page
  const opensPeople = (key, value, title, ids, note) => {
    if (!value || !ids.length) return esc(value);
    const names = ids.toSorted((a, b) => (eventsOf.get(b) ?? 0) - (eventsOf.get(a) ?? 0) || nameOf(a).localeCompare(nameOf(b))).map(nameOf);
    return opensNew(key, value, { title, items: [...(note ? [`<small>${esc(note)}</small>`] : []), ...names.map(esc)] });
  };

  const listOfDate = new Map(attendanceRows.map((row) => [row.date, [...entrantIds(row).keys()]]));
  return {
    popups, addPopup, opens, opensNew, opensPeople, nameOf, personLink,
    personAndEvents: (id, tag) => `${personLink(id, tag)} · ${opens(`e:${id}`, count(eventsOf.get(id), 'event'))}`,
    // who was there on a date. start.gg's attendee count can differ from the saved bracket lists, and the popup says so
    opensAttendees(t, attendees) {
      const date = dstr(t.startAt);
      const ids = listOfDate.get(date) ?? [];
      const note = ids.length === attendees ? null : `The number in the table is ${attendees}, from start.gg. These are the ${ids.length} `
        + "people on this date's saved bracket lists, without anyone who only got DQed at that event.";
      return opensPeople(`att:${date}:${attendees}`, attendees, `${date} · ${count(ids.length, 'player')}`, ids, note);
    },
    // wins and top 8s from any group of brackets, like redemption or a side bracket, each opening its own results
    groupResults(prefix, label, rows) {
      const results = resultsBy(rows, resultLink);
      return ({ id, tag }, kind) => {
        const links = (results.get(id) ?? []).filter(({ placement }) => kind === 'top8' || placement === 1).map(({ link }) => link);
        if (!links.length) return '0';
        const amount = count(links.length, kind === 'win' ? 'win' : 'top 8');
        return opensNew(`${prefix}:${kind}:${id}`, links.length, { title: `${tag} · ${label} · ${amount}`, links });
      };
    },
  };
}

