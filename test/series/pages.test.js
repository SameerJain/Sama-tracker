// the built pages, checked against their own data. nights get added all the time, so nothing here names a leader or a count
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { previewPage } from '../../series/page/preview.mjs';
import { loadPlayerAliases } from '../../series/stats/players.mjs';
import {
  BUILT, cardIdsOf, cardOf, MNSB, numberIn, popupsOf, readMarkup, readPage, readSaved, rowsOf, sectionsOf, textOf, tilesOf, UB,
} from '../helpers/built-pages.js';

const HOMES = [`${MNSB}/index.html`, `${UB}/index.html`];
const OVERALL = [...HOMES, `${UB}/melee.html`];
const plain = (html) => textOf(html).replaceAll('&amp;', '&');
// the people on a player popup, after its note and sums
const everyoneIn = (items) => items.slice(items.indexOf('<b>Everyone</b>') + 1);
const lengthOf = (popup) => (popup.links ?? popup.sets ?? popup.items.filter((item) => !item.startsWith('<small>'))).length;

test('no page has a broken value, a link to nowhere, a table with no rows or a block on zooming in', () => {
  for (const file of BUILT) {
    const page = readMarkup(file);
    const broken = /start\.gg\/(undefined|null)\b|>\s*(undefined|null|NaN|Infinity)\s*<|\[object Object\]|Invalid Date/;
    assert.doesNotMatch(page, broken, file);
    // the top winners tables fill in as the history plays, and say when they're empty
    const empty = [...page.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/g)].filter(
      ([table]) => !/<td/.test(table) && !/runs-winners/.test(table),
    );
    assert.deepEqual(empty, [], file);
    assert.match(page, /<meta name="viewport" content="width=device-width,initial-scale=1">/, file);
  }
});

test('what the owner took off the pages stays off', () => {
  const gone = [
    /Most top-8 finishes without a tournament win/i, /<h3>(Top-8 rate by|Form: the last|Most lopsided)/, />(Tier|Loyalist|Ult)</,
    /Titles so far|No titles yet/, /before rebrand/i, /haven't been back/, /Biggest upsets|Elo estimate|Bot estimate/, /API-accessible/,
    /Where the club played|The usual home moved/, /Favourites, upsets|The favourite won|Tournament-win spread/,
    /The TOs? who ran these events/, /Every number (here|on this page) comes from start\.gg/, /class="pagefoot"|Built \d{4}-\d\d-\d\d/,
    /Show \d+ more/, /Smash Royale(?! Series)<\/(a|span)>/, /Not every start\.gg profile|not where they were when they played/,
  ];
  for (const file of BUILT) {
    const page = readMarkup(file);
    for (const words of gone) assert.doesNotMatch(page, words, file);
  }
});

test('a page says event and never night, outside the names TOs gave them', () => {
  // a name can have it in lowercase too, like Monday night Smash Ball, so this goes by the word before it
  const said = /\b([Aa]|[Tt]he|[Ee]ach|[Ee]very|that|those|whole|[Bb]iggest|most|club) nights?\b/;
  for (const file of BUILT) {
    const popups = Object.values(popupsOf(readPage(file))).map(({ links, sets, ...popup }) => JSON.stringify(popup));
    for (const html of [readMarkup(file), ...popups]) assert.ok(!said.test(html), `${file}: ${html.match(said)?.[0]}`);
  }
});

test('corners stay pointy, and only real circles and map pins are round', () => {
  const picture = previewPage({ name: 'A', tiles: [['Sets', 1]], host: 'h', color: '#000', icon: 'x' });
  for (const [file, page] of [...BUILT.map((each) => [each, readMarkup(each)]), ['the link preview', picture]]) {
    for (const [, corners] of page.matchAll(/border-radius:\s*([^;}"']+)/g)) {
      assert.match(corners.trim(), /^([012](px)?|50%|50% 50% 50% 0)(!important)?$/, file);
    }
  }
});

test('the menu lists every card on a page in the order they come, under the same sections', () => {
  for (const file of BUILT) {
    const page = readPage(file);
    const menu = page.match(/<nav class="side">([\s\S]*?)<\/nav>/)[1];
    const links = [...menu.matchAll(/<a href="#(\w[\w-]*)">([^<]+)/g)];
    assert.deepEqual(links.map((link) => link[1]), cardIdsOf(page), file);
    assert.equal(new Set(links.map((link) => link[2])).size, links.length, `${file}: two links read the same`);
    const heads = [...menu.matchAll(/<span class="navhead">([^<]+)/g)].map((head) => head[1]);
    // the whole-history numbers sit above the options, outside the sections
    assert.deepEqual(heads.filter((head) => head !== 'By the numbers'), sectionsOf(page), file);
    assert.equal(heads.at(-1), 'About', file);
  }
});

test('MNSB opens like UB Smash: numbers, then the options, then the history, each game in a color of its own', () => {
  const themes = [];
  for (const file of [...HOMES, ...['melee', 'sf6', 'rivals'].map((game) => `${MNSB}/${game}.html`)]) {
    const page = readPage(file);
    if (HOMES.includes(file)) {
      const order = ['id="numbers"', 'id="viewswitch"', 'id="runs"'].map((id) => page.indexOf(id));
      assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], file);
    }
    const [, view] = page.match(/<body data-view="([^"]+)"/);
    themes.push(page.match(new RegExp(`body\\[data-view=["']${view}["']\\]\\s*\\{[^}]*--accent:\\s*(#[0-9a-f]+)`))[1]);
  }
  assert.equal(new Set(themes).size, themes.length);
});

test('confirmed accounts are one person on both series', () => {
  const { folded } = loadPlayerAliases();
  for (const file of [`${MNSB}/data/attendance.json`, `${UB}/data/all/attendance.json`]) {
    const people = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(people.filter(({ id }) => folded.has(String(id))), [], file);
    // both have played in both series on more than one account
    for (const tag of ['MRW', 'Kabayeezy']) assert.equal(people.filter((person) => person.tag === tag).length, 1, `${file} ${tag}`);
  }
});

test('an account that never won links where it played instead of ending at zero', () => {
  const { items } = popupsOf(readPage(`${UB}/index.html`))['pa:1256099'];
  const winless = items.flatMap((item, i) => (/(?:^|[>\s·])0 tournament wins/.test(item) ? [i] : []));
  assert.ok(winless.length);
  for (const i of winless) {
    assert.match(items[i], /appearances below/);
    assert.match(items[i + 1], /href="https:\/\/www\.start\.gg\/tournament\//);
  }
});

test('every number on by-the-numbers opens what it counts, and how it adds up', () => {
  const page = readPage(`${UB}/index.html`);
  const popups = popupsOf(page);
  const tiles = tilesOf(cardOf(page, 'numbers').split('id="viewswitch"')[0]);
  assert.equal(Object.keys(tiles).length, 7);
  const valueOf = (label) => numberIn(tiles[label].value);
  const popup = (label) => popups[tiles[label].key];
  for (const label of Object.keys(tiles)) assert.match(popup(label).items[0], /^<small>.+<\/small>$/, label);
  for (const label of ['Events held', 'Brackets run', 'Sets played', 'Games played']) {
    const parts = popup(label).items[0]
      .match(/([\d,]+) from on and off weeks, ([\d,]+) more from Melee-only events and ([\d,]+) more from Misc\. Events\./).slice(1);
    assert.equal(parts.reduce((sum, part) => sum + numberIn(part), 0), valueOf(label), label);
  }
  for (const label of ['Brackets run', 'Events held']) assert.equal(popup(label).links.length, valueOf(label), label);
  // each game's bracket is its own, so there are more of them than events
  assert.ok(valueOf('Brackets run') > valueOf('Events held'));
  // two tournaments on one date share a row, and neither loses its link
  const shared = popup('Events held').links.filter((link) => link.also?.length);
  assert.ok(shared.length && shared.every((link) => link.also.every((other) => other.u.startsWith('https://www.start.gg/tournament/'))));
  // a year each, and together they hold every event
  const years = popup('School years').items.slice(1);
  assert.equal(years.length, valueOf('School years'));
  assert.equal(years.reduce((sum, line) => sum + Number(line.match(/· (\d+) event/)[1]), 0), valueOf('Events held'));
  // someone only at a Melee-only event or a Misc. Event still has their events behind them
  const people = everyoneIn(popup('Unique lifetime players').items);
  assert.ok(people.every((item) => popups[item.match(/data-k="([^"]+)"/)[1]].links.length));
});

test('the sums on a player popup add up to everyone on it', () => {
  const files = [...HOMES, `${MNSB}/melee.html`, ...['on-weeks', 'royale', 'online', 'melee'].map((view) => `${UB}/${view}.html`)];
  for (const file of files) {
    const { items } = popupsOf(readPage(file))['metric:players'];
    const lists = items.filter((item) => item.includes('class="sumlist"'));
    // a view with one game has nothing to split by game
    if (file.endsWith('melee.html')) assert.ok(!lists.some((item) => item.startsWith('<b>By game')), file);
    for (const list of lists) {
      const lines = [...list.matchAll(/<td>([^<]+)<\/td><td>([^<]+)<\/td>/g)].map(([, label, value]) => [label, numberIn(value)]);
      const [, total] = lines.pop();
      assert.equal(total, everyoneIn(items).length, file);
      assert.equal(lines.reduce((sum, [label, value]) => sum + (label.startsWith('−') ? -value : value), 0), total, file);
    }
  }
});

test('only someone whose one trace is a DQ leaves the player count', () => {
  const page = readPage(`${UB}/index.html`);
  const listed = new Set(rowsOf(page, 'attended-tbl').map((cells) => plain(cells[1]).split(' / ')[0]));
  // nothing but DQs, then only DQs from someone who won a bracket, and a DQ on one account by someone who played on another
  assert.deepEqual(['Mossy', 'Prismech', 'Tibarn'].map((tag) => listed.has(tag)), [false, true, true]);
  const { items } = popupsOf(page)['metric:players'];
  assert.ok(items.some((item) => /signed up but only ever got DQed<\/td><td>\d+/.test(item)));
});

test('nobody\'s singles events pass their total events, now that a DQ-only night counts for neither', () => {
  for (const file of [...HOMES, `${UB}/royale.html`]) {
    const page = readPage(file);
    const events = new Map(rowsOf(page, 'attended-tbl').map((cells) => [plain(cells[1]), numberIn(plain(cells[2]))]));
    const form = rowsOf(page, 'form-tbl');
    assert.ok(form.length, file);
    for (const cells of form) assert.ok(numberIn(plain(cells[2])) <= events.get(plain(cells[1])), `${file}: ${plain(cells[1])}`);
  }
});

test('a melee night\'s crowd is who entered its melee bracket, never the whole night', () => {
  const sources = {
    [`${UB}/melee.html`]: ['ub-smash-royale', 'ub-smash-royale/melee'],
    [`${MNSB}/melee.html`]: ['monday-night-smashball'],
  };
  for (const [file, folders] of Object.entries(sources)) {
    const lists = Map.groupBy(folders.flatMap((folder) => readSaved(`${folder}/attendance-melee.json`)), (list) => list.tournamentId);
    const peopleOn = (night) =>
      new Set(
        lists
          .get(night.id)
          .flatMap((list) => list.entrants)
          .flatMap((entrant) => entrant.players.map(({ id }) => id)),
      );
    const nights = folders.flatMap((folder) => readSaved(`${folder}/tournaments-events.json`)).filter((night) => lists.has(night.id));
    const crowds = new Map(nights.map((night) => [night.slug, peopleOn(night).size]));
    const rows = rowsOf(readPage(file), 'all-tbl').map((cells) => [cells[1].match(/start\.gg\/([^"]+)/)[1], numberIn(plain(cells[2]))]);
    const known = rows.filter(([slug]) => crowds.has(slug));
    assert.ok(known.length > 5, file);
    for (const [slug, crowd] of known) assert.equal(crowd, crowds.get(slug), `${file} ${slug}`);
  }
});

test('a night reads the date it happened in Buffalo, whatever the time in utc', () => {
  // UB runs on wednesdays and fridays and Monday Night SmashBall on mondays, evenings included
  for (const [file, weekdays] of [[`${MNSB}/index.html`, [1]], [`${UB}/royale-on-weeks.html`, [3, 5]]]) {
    for (const [date] of rowsOf(readPage(file), 'all-tbl')) {
      assert.ok(weekdays.includes(new Date(`${plain(date).replaceAll(' ', '')}T12:00:00Z`).getUTCDay()), `${file}: ${date}`);
    }
  }
});

test('the overview tiles open their lists, and a character opens everyone who played it', () => {
  for (const file of [...HOMES, `${UB}/off-weeks.html`]) {
    const page = readPage(file);
    const popups = popupsOf(page);
    const byKey = Object.fromEntries(Object.values(tilesOf(page)).map(({ key, value }) => [key, value]));
    for (const key of ['metric:events', 'metric:players', 'metric:attendance', 'metric:sets'])
      assert.ok(byKey[key] && popups[key], `${file}: ${key}`);
    const { items } = popups['metric:players'];
    assert.match(items[0], /The player count is a best guess/, file);
    assert.match(byKey['metric:players'], /^~/, file);
    assert.equal(everyoneIn(items).length, numberIn(byKey['metric:players']), file);
    const characters = Object.entries(popups).filter(([key]) => key.startsWith('c:'));
    assert.ok(characters.length, file);
    for (const [, { title, items: lines }] of characters) assert.equal(lines.length - 2, parseInt(lines[1], 10), `${file}: ${title}`);
  }
});

test('the most wins tile and each year\'s cell name everyone level at the top, and open all their wins', () => {
  let ties = 0;
  for (const file of BUILT) {
    const page = readPage(file);
    const popups = popupsOf(page);
    const cells = [...page.matchAll(/data-k="(top:ya?:[^"]+)">([^<]*)<\/button>/g)].map(([, key, value]) => ({ key, value }));
    for (const { key, value } of [tilesOf(page)['Most wins'], ...cells].filter(Boolean)) {
      const [, names, wins] = value.replaceAll('&amp;', '&').match(/^(.+) \((\d+)\)$/);
      const { title, links } = popups[key];
      const people = [...new Set(links.map((link) => link.g?.replaceAll('&amp;', '&') ?? names))];
      assert.equal(links.length, Number(wins) * people.length, `${file} ${key}`);
      if (people.length === 1) assert.ok(title.startsWith(people[0]), `${file} ${key}: ${title}`);
      else {
        ties++;
        assert.ok(title.startsWith(`${people.length} players tied · ${wins} `), `${file} ${key}: ${title}`);
        assert.deepEqual(names.split(', ').sort(), people.length > 3 ? [`${people.length} tied`] : people.sort(), `${file} ${key}`);
      }
    }
  }
  assert.ok(ties, 'the saved data has some, or the tied half checked nothing');
});

test('each year\'s champion count opens that many champions, with how many each won', () => {
  for (const file of OVERALL) {
    const page = readPage(file);
    const popups = popupsOf(page);
    const cells = [...page.matchAll(/data-k="(champs:ya?:\d+)">(\d+)</g)];
    assert.ok(cells.length, file);
    for (const [, key, champions] of cells) {
      const byWinner = Object.entries(Object.groupBy(popups[key].links, (link) => link.g));
      assert.equal(byWinner.length, Number(champions), `${file} ${key}`);
      for (const [name, wins] of byWinner) assert.equal(Number(name.match(/ · (\d+) wins?$/)[1]), wins.length, `${file} ${key}`);
    }
  }
});

test('a number that stands for a list opens a list that long', () => {
  const kinds = ['ret:active', 'ret:new', 'ret:retained', 'reached', 'nw', 'm', 'h2h', 'x'];
  for (const file of [...OVERALL, `${UB}/royale.html`]) {
    const page = readPage(file);
    const popups = popupsOf(page);
    const cells = [...page.matchAll(/data-k="((ret:[a-z]+|side\d+|reached|run|nw|m|y|ya|h2h|melee|red|x):[^"]*)">([\d,]+)</g)];
    const missing = kinds.filter((kind) => !cells.some((cell) => cell[2] === kind));
    assert.deepEqual(missing.filter((kind) => !(file.endsWith('melee.html') && kind === 'x')), [], file);
    for (const [, key, , value] of cells) {
      const popup = popups[key.replaceAll('&amp;', '&').replaceAll('&quot;', '"')];
      assert.equal(lengthOf(popup), numberIn(value), `${file}: ${popup.title}`);
    }
    // start.gg's own number can differ from the saved lists of who came on a date, and then the popup says so
    for (const [, key, value] of page.matchAll(/data-k="(att:[^"]+)">(\d+)</g)) {
      if (lengthOf(popups[key]) !== Number(value))
        assert.match(popups[key].items[0], /^<small>The number in the table is/, `${file}: ${key}`);
    }
  }
});

test('a set\'s link goes under its event, since start.gg sends a bare set link to a 404', () => {
  for (const file of OVERALL) {
    const page = readPage(file);
    assert.doesNotMatch(page, /start\.gg\/set\//, file);
    const sets = Object.values(popupsOf(page)).flatMap((popup) => popup.sets ?? []);
    assert.ok(sets.length, file);
    for (const set of sets) {
      assert.match(set.u, /^https:\/\/www\.start\.gg\/tournament\/[^/]+\/event\/[^/]+$/, `${file}: ${set.n}`);
      assert.ok(set.id, `${file}: ${set.n}`);
    }
  }
});

test('nothing to download ranks people by tier or podium', () => {
  for (const folder of [`${MNSB}/data`, `${MNSB}/data/melee`, `${UB}/data`, `${UB}/data/all`, `${UB}/data/melee`]) {
    for (const file of readdirSync(folder).filter((name) => name.endsWith('.csv'))) {
      const [headers] = readFileSync(`${folder}/${file}`, 'utf8').split('\n');
      assert.doesNotMatch(headers, /tier|loyal|podium/i, `${folder}/${file}`);
    }
  }
});

test('month averages show one decimal, and only months exactly level are named together', () => {
  for (const file of BUILT.filter((each) => cardOf(readPage(each), 'season'))) {
    const card = cardOf(readPage(file), 'season');
    const table = card.slice(card.indexOf('<table'));
    const months = rowsOf(table, '<table').map((cells) => cells.map(plain)).filter(([, events]) => Number(events))
      .map(([name, events, shown, total]) => ({ name, shown, exact: Number(total) / Number(events) }));
    for (const { name, shown, exact } of months) {
      assert.match(shown, /^\d+\.\d$/, `${file} ${name}`);
      assert.ok(Math.abs(Number(shown) - exact) <= 0.0501, `${file} ${name}`);
    }
    const averages = months.map((month) => month.exact);
    for (const [label, value] of [['Quietest', Math.min(...averages)], ['Biggest', Math.max(...averages)]]) {
      const named = card.match(new RegExp(`${label}[^:]*: <b>([^<]+)</b>`))[1];
      for (const { name, exact } of months) assert.equal(named.includes(name), exact === value, `${file} ${label} ${name}`);
    }
  }
});

test('the largest crowd names every night level with it, and the top 10 keeps everyone level with its last row', () => {
  for (const file of [...HOMES, `${MNSB}/melee.html`, `${UB}/melee.html`, `${UB}/royale-off-weeks.html`]) {
    const page = readPage(file);
    const card = cardOf(page, 'crowds');
    const largest = Number(card.match(/Largest Attendance: (\d+)/)[1]);
    const crowds = rowsOf(card, '<table').map((cells) => Number(plain(cells[3])));
    const level = crowds.filter((crowd) => crowd === largest).length;
    assert.equal(card.split('<h3>Top 10 crowds')[0].match(/<p><a href=/g).length, level, file);
    assert.ok(popupsOf(page)['metric:attendance'].links.length >= level, file);
    assert.ok(crowds.length >= 10 && crowds.slice(10).every((crowd) => crowd === crowds[9]), file);
    assert.equal(card.includes('Top 10 crowds, with ties'), crowds.length > 10, file);
  }
});

test('each table\'s rows line up with its headers', () => {
  const tables = {
    'form-tbl': ['#', 'Player', 'Events', 'Top 8s', 'Top-8 rate'],
    'attended-tbl': ['#', 'Player', 'Events', 'Aliases'],
    '<h3>First tournament wins</h3>': ['Date', 'Champion'],
    '<div class="card" id="redemption"': ['#', 'Player', 'Redemption wins', 'Top 8s'],
  };
  for (const [from, headers] of Object.entries(tables)) {
    const pages = BUILT.map(readPage).filter((page) => rowsOf(page, from));
    assert.ok(pages.length, from);
    for (const page of pages) {
      const table = page.slice(page.indexOf(from.startsWith('<') ? from : `id="${from}"`));
      assert.deepEqual([...table.slice(0, table.indexOf('<td')).matchAll(/<th\b[^>]*>([^<]*)/g)].map((header) => header[1]), headers);
      assert.ok(rowsOf(page, from).every((cells) => cells.length === headers.length), from);
    }
  }
});

test('rivalries are the ten pairs with the most sets, most first', () => {
  for (const file of [...HOMES, ...['on-weeks', 'royale', 'royale-on-weeks'].map((view) => `${UB}/${view}.html`)]) {
    const sets = rowsOf(readPage(file), 'rivals-tbl').map((cells) => Number(plain(cells[3])));
    assert.equal(sets.length, 10, file);
    assert.deepEqual(sets, sets.toSorted((a, b) => b - a), file);
  }
});

test('each game\'s page lists only its own doubles', () => {
  for (const [view, own, other] of [['index', 'Ultimate', 'Melee'], ['melee', 'Melee', 'Ultimate']]) {
    const card = cardOf(readPage(`${MNSB}/${view}.html`), 'doubles');
    assert.ok(card.includes(`<h3>${own} doubles</h3>`), view);
    assert.ok(!card.includes(`<h3>${other} doubles</h3>`), view);
  }
});

test('the ten notable upsets are winners and opponents, with nothing about how they were picked', () => {
  // the history behind them is 55MB and gitignored, so CI builds the pages without it and the card says so
  const hasHistory = existsSync('series/data/global-player-history.json');
  for (const file of BUILT.filter((each) => cardOf(readPage(each), 'upsets'))) {
    const card = cardOf(readPage(file), 'upsets');
    if (!hasHistory) assert.match(card, /No global-history snapshot is saved for this view yet\./, file);
    if (!hasHistory || card.includes('No upsets to show here yet')) continue;
    const upsets = rowsOf(card, '<h3>Notable upsets</h3>');
    assert.ok(upsets.length >= 1 && upsets.length <= 10, file);
    assert.doesNotMatch(card, /prior record|Prior H2H|Pregame prediction|>Loser</, file);
  }
});

test('a page counts events and never a separate number of tournaments', () => {
  for (const file of BUILT.filter((each) => !each.endsWith('nasb.html'))) {
    const page = readMarkup(file);
    const shown = textOf(page.replace(/<style[\s\S]*?<\/style>/g, ' '));
    assert.deepEqual(shown.match(/\b[\d,]+ (?:source )?tournaments?\b/g), null, file);
    const tiles = tilesOf(page);
    assert.ok(page.match(/<title>([^<]+)/)[1].includes(`: ${(tiles['Events held'] ?? tiles.Events).value} event`), file);
  }
});
