import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { characterCoverage, firstTournamentWins } from '../series/shared/compute.mjs';
import { coverageNote } from '../series/shared/page.mjs';
import { loadPlayerAliases } from '../series/shared/players.mjs';
import { HUB } from '../series/configs.mjs';

const html = (name) => readFileSync(name, 'utf8');

test('with the hub\'s link off, no series page links to it or names it in the switcher', () => {
  if (HUB.linked !== false) return;
  const registry = JSON.parse(readFileSync('series/series.json', 'utf8'));
  for (const { outDir } of Object.values(registry)) {
    for (const name of readdirSync(outDir).filter((file) => file.endsWith('.html'))) {
      const page = html(`${outDir}/${name}`);
      assert.ok(!page.includes(HUB.url), `${outDir}/${name} links to the hub`);
      assert.ok(!page.match(/<p class="series-switch">.*?<\/p>/)[0].includes(HUB.short), `${outDir}/${name} still names the hub`);
    }
  }
});
// a built page's popups, with each list's link numbers put back as the links
const popups = (page) => {
  const table = JSON.parse(page.match(/const WINLINKS = (.*?);\n/)[1]);
  const info = JSON.parse(page.match(/const WININFO = (.*?);\n/)[1]);
  for (const entry of Object.values(info)) {
    if (entry.links) entry.links = entry.links.map((i) => table[i]);
    if (entry.sets) entry.sets = entry.sets.map(([i, id, text]) => ({ ...table[i], id, text }));
  }
  return info;
};
// the people on a player popup, after its note and sums
const everyoneIn = (items) => items.slice(items.indexOf('<b>Everyone</b>') + 1);

test('character coverage uses scored games and completed sets as explicit denominators', () => {
  const sets = Array.from({ length: 15 }, (_, i) => ({ id: i + 1, wScore: 2, lScore: i < 10 ? 1 : 0 }));
  const games = [1, 1, 1, 2, 2, 2, 3, 3].map((setId) => ({ setId, wChar: 'Fox', lChar: 'Mario' }));
  const coverage = characterCoverage([{ sets, games }]);
  assert.equal(coverage.gamePercent, 20);
  // only sets 1 and 2 had all three games reported
  assert.equal(coverage.setPercent, 2 / 15 * 100);
  const note = coverageNote(coverage);
  assert.match(note, /20\.0%.*8 of 40 scored games/);
  assert.match(note, /13\.3%.*Only 2 of 15 sets have both characters reported for every game/);
  assert.match(note, /Character reporting is VERY THIN/);
  assert.match(coverageNote(characterCoverage([])), /Game coverage: unavailable/);
});

test('first main-bracket wins and their totals exclude redemption, including an earlier redemption win', () => {
  const result = (id, eventName, startAt, winner) => ({ eventId: id, eventName, startAt, standings: [{ placement: 1, players: [{ id: winner, tag: 'P' + winner }] }] });
  const rows = firstTournamentWins([
    result(1, 'Redemption', 10, 1), result(2, 'Ultimate Singles', 20, 2), result(3, 'Ultimate Singles', 30, 1),
    result(4, 'Redemption Bracket', 40, 1), result(5, 'Ultimate Singles', 50, 1),
  ]);
  assert.deepEqual(rows.map((r) => [r.id, r.startAt, r.wins]), [['1', 30, 2], ['2', 20, 1]]);
});

test('confirmed account groups apply to both series without view-dependent guesses', () => {
  const { folded } = loadPlayerAliases();
  assert.equal(folded.get('2484417'), '297614');
  assert.equal(folded.get('3361937'), '297614');
  assert.equal(folded.get('2236927'), '1256099');
  for (const file of ['monday-night-smashball/data/attendance.json', 'ub-smash-royale/data/all/attendance.json']) {
    const rows = JSON.parse(html(file));
    assert.equal(rows.filter((r) => r.tag === 'MRW').length, 1, file);
    assert.equal(rows.filter((r) => r.tag === 'Kabayeezy').length, 1, file);
    assert.ok(rows.every((r) => !folded.has(String(r.id))), file);
  }
});

test('built pages show coverage, unique lifetime players and no invented attendance tiers or abbreviated game tags', () => {
  for (const file of ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/melee.html']) {
    const page = html(file);
    assert.match(page, /Game coverage:/, file);
    assert.match(page, /Set coverage:/, file);
    assert.match(page, /class="chead"/, file);
    assert.doesNotMatch(page, />Tier<|>Loyalist<|>Ult<|Titles so far|No titles yet/, file);
  }
  assert.match(html('ub-smash-royale/index.html'), />Unique lifetime players</);
});

test('NASB lives on its own page and Misc contains no attendance charts', () => {
  const page = html('ub-smash-royale/one-offs.html');
  assert.doesNotMatch(page, /id="misc-brackets"/);
  assert.doesNotMatch(page, /Nickelodeon|own page, linked above as NASB/);
  assert.doesNotMatch(page, /id="att"|id="crowds"|class="attchart"/);
  assert.doesNotMatch(html('ub-smash-royale/index.html'), /id="misc-brackets"/);
  const nasb = html('ub-smash-royale/nasb.html');
  assert.match(nasb, /id="misc-brackets"/);
  assert.match(nasb, /Nickelodeon All-Star Brawl/);
  assert.match(nasb, /id="nasb-stats"/);
  assert.doesNotMatch(nasb, /id="att"|id="crowds"|class="attchart"|id="winners"|id="doubles"|id="recent"|id="all-tbl"/);
});

test('zero-win alias entries link their appearances instead of ending at zero', () => {
  const page = html('ub-smash-royale/index.html');
  const popup = popups(page)['pa:1256099'];
  assert.ok(popup);
  let checked = 0;
  popup.items.forEach((item, i) => {
    if (!/(?:^|[>\s·])0 tournament wins/.test(item)) return;
    assert.match(item, /appearances below/);
    assert.match(popup.items[i + 1], /href="https:\/\/www\.start\.gg\/tournament\//);
    checked++;
  });
  assert.ok(checked > 0);
});

test('every number on by-the-numbers opens what it counts, and how it adds up', () => {
  const page = html('ub-smash-royale/index.html');
  const info = popups(page);
  const start = page.indexOf('id="numbers"');
  // the card sits right above the options
  const card = page.slice(start, page.indexOf('id="viewswitch"', start));
  const tiles = Object.fromEntries([...card.matchAll(/data-k="([^"]+)"><span>([^<]+)<\/span><b>([^<]*)<\/b>/g)].map((m) => [m[2], { key: m[1], value: Number(m[3].replace(/[^\d]/g, '')) }]));
  assert.equal(Object.keys(tiles).length, 7);
  for (const [label, { key }] of Object.entries(tiles)) assert.match(info[key]?.items?.[0] ?? '', /^<small>.+<\/small>$/, label);
  const popup = (label) => info[tiles[label].key];
  // each of these says how its number breaks down, and the parts add up to it
  for (const label of ['Events held', 'Brackets run', 'Sets played', 'Games played']) {
    const parts = popup(label).items[0].match(/([\d,]+) from on and off weeks, ([\d,]+) more from Melee-only events and ([\d,]+) more from Misc\. Events\./);
    assert.ok(parts, label);
    assert.equal(parts.slice(1).reduce((sum, part) => sum + Number(part.replace(/,/g, '')), 0), tiles[label].value, label);
  }
  // the lists behind them are as long as the numbers, and every link goes somewhere
  assert.equal(popup('Brackets run').links.length, tiles['Brackets run'].value);
  assert.equal(popup('Events held').links.length, tiles['Events held'].value);
  assert.match(popup('Events held').title, new RegExp(`^${tiles['Events held'].value} events$`));
  // two tournaments on one date share a row, and neither loses its link
  const shared = popup('Events held').links.filter((link) => link.also?.length);
  assert.ok(shared.length > 0);
  assert.ok(shared.every((link) => link.also.every((other) => other.u.startsWith('https://www.start.gg/tournament/'))));
  for (const label of ['Events held', 'Brackets run', 'Sets played', 'Games played', 'Running since']) {
    assert.ok(popup(label).links.length > 0, label);
    assert.ok(popup(label).links.every((link) => /^https:\/\/www\.start\.gg\/(?:tournament\/)/.test(link.u) && !link.u.includes('undefined')), label);
  }
  // a year each, and together they hold every event
  const years = popup('School years').items.slice(1);
  assert.equal(years.length, tiles['School years'].value);
  assert.equal(years.reduce((sum, line) => sum + Number(line.match(/· (\d+) event/)[1]), 0), tiles['Events held'].value);
  // someone only at a Melee-only event or a Misc. Event still has their events behind them
  const players = popup('Unique lifetime players').items;
  assert.ok(everyoneIn(players).every((item) => info[item.match(/data-k="([^"]+)"/)[1]]?.links.length));
  // every list of sums on it ends on the number on the tile, and its rows add up to it
  const lists = players.filter((item) => item.includes('class="sumlist"'));
  assert.equal(lists.length, 3);
  for (const list of lists) {
    const values = [...list.matchAll(/<td>([^<]+)<\/td><td>([^<]+)<\/td>/g)].map((m) => [m[1], Number(m[2].replace(/[^\d]/g, ''))]);
    const total = values.pop()[1];
    assert.equal(total, tiles['Unique lifetime players'].value);
    assert.equal(values.reduce((sum, [label, value]) => sum + (label.startsWith('−') ? -value : value), 0), total, list);
  }
});

test('the sums on a player popup add up on every view, and a view with one game skips that list', () => {
  for (const file of ['monday-night-smashball/index.html', 'monday-night-smashball/melee.html', 'ub-smash-royale/on-weeks.html', 'ub-smash-royale/royale.html', 'ub-smash-royale/online.html', 'ub-smash-royale/melee.html']) {
    const info = popups(html(file));
    const items = info['metric:players'].items;
    const lists = items.filter((item) => item.includes('class="sumlist"'));
    if (file.endsWith('melee.html')) assert.ok(!lists.some((item) => item.startsWith('<b>By game')), file);
    for (const list of lists) {
      const values = [...list.matchAll(/<td>([^<]+)<\/td><td>([^<]+)<\/td>/g)].map((m) => [m[1], Number(m[2].replace(/[^\d]/g, ''))]);
      const total = values.pop()[1];
      assert.equal(total, everyoneIn(items).length, file);
      assert.equal(values.reduce((sum, [label, value]) => sum + (label.startsWith('−') ? -value : value), 0), total, file);
    }
  }
});

test('only someone whose one trace is a DQ leaves the player count, on the page as well as the tile', () => {
  const page = html('ub-smash-royale/index.html');
  const start = page.indexOf('id="attended-tbl"');
  const table = page.slice(start, page.indexOf('</table>', start));
  const listed = (name) => table.includes(`>${name}<`);
  // nothing but DQs across 3 nights
  assert.ok(!listed('Mossy'));
  // only DQs too, but a winner of a bracket, and kept for that
  assert.ok(listed('Prismech'));
  // DQed on one account and played on another
  assert.ok(listed('Tibarn'));
  const players = popups(page)['metric:players'].items;
  assert.ok(players.some((item) => /signed up but only ever got DQed<\/td><td>\d+/.test(item)));
});

test('nobody\'s singles events pass their total events, now that a DQ-only night counts for neither', () => {
  const cells = (page, id) => {
    const start = page.indexOf(`id="${id}"`);
    return page.slice(start, page.indexOf('</table>', start)).split('<tr').slice(2).map((row) => row.split('</td>').map((cell) => cell.replace(/<[^>]+>/g, '').replace(/^[^>]*>/, '').trim()));
  };
  for (const file of ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/royale.html']) {
    const page = html(file);
    const events = new Map(cells(page, 'attended-tbl').map((row) => [row[1], Number(row[2])]));
    const rows = cells(page, 'form-tbl');
    assert.ok(rows.length > 0, file);
    for (const row of rows) assert.ok(Number(row[2]) <= events.get(row[1]), `${file}: ${row[1]} has ${row[2]} singles events and ${events.get(row[1])} in all`);
  }
});

test('a melee page goes by melee brackets, never the ultimate one the same night', () => {
  const page = html('monday-night-smashball/melee.html');
  const nights = JSON.parse(readFileSync('research_notes/monday-night-smashball/tournaments-events.json', 'utf8'));
  const start = page.indexOf('id="all-tbl"');
  const rows = page.slice(start, page.indexOf('</table>', start)).split('<tr>').slice(2);
  assert.ok(rows.length > 0);
  for (const row of rows) {
    const slug = row.match(/href="https:\/\/www\.start\.gg\/([^"]+)"/)[1];
    const shown = row.split('</td><td')[3].replace(/^[^>]*>/, '').replace(/<[^>]+>/g, '');
    const brackets = nights.find((t) => t.slug === slug).events.filter((e) => e.videogame?.id === 1);
    assert.ok(brackets.some((e) => String(e.numEntrants) === shown), `${slug}: ${shown}`);
  }
});

test('a night reads the date it happened in Buffalo, whatever the time in utc', () => {
  // UB runs on wednesdays and Monday Night SmashBall on mondays, evenings included
  for (const [file, weekdays] of [['monday-night-smashball/index.html', [1]], ['ub-smash-royale/royale-on-weeks.html', [3, 5]]]) {
    const page = html(file);
    const start = page.indexOf('id="all-tbl"');
    const dates = [...page.slice(start, page.indexOf('</table>', start)).matchAll(/<tr><td><b>(\d{4})<\/b>(-\d\d-\d\d)<\/td>/g)].map((m) => m[1] + m[2]);
    assert.ok(dates.length > 0, file);
    for (const date of dates) assert.ok(weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()), `${file}: ${date}`);
  }
});

test('shared overview and top-8 result cells have source lists, and character popups name actual players', () => {
  for (const file of ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/off-weeks.html']) {
    const page = html(file);
    const info = popups(page);
    for (const key of ['metric:events', 'metric:players', 'metric:attendance', 'metric:sets']) {
      assert.match(page, new RegExp(`class="viewtile clickable" data-k="${key}"`), file);
      assert.ok(info[key], `${file}: ${key}`);
    }
    assert.match(page, />Unique lifetime players<|>Largest Attendance</, file);
    assert.ok(info['metric:events'].links.every((l) => l.u.startsWith('https://www.start.gg/tournament/')));
    const players = info['metric:players'].items;
    // why the count is a guess comes first, above the long list
    assert.match(players[0], /The player count is a best guess/, file);
    assert.ok(everyoneIn(players).every((item) => /data-k="(?:all-)?e:/.test(item)), file);
    // the list is as long as the number on the tile
    const tiles = Object.fromEntries([...page.slice(page.indexOf('class="viewtiles')).matchAll(/data-k="([^"]+)"><span>[^<]+<\/span><b>([^<]*)<\/b>/g)].map((m) => [m[1], m[2]]));
    assert.equal(everyoneIn(players).length, Number(tiles['metric:players'].replace(/[^\d]/g, '')), file);
    const top8 = Object.values(info).find((r) => /top 8/.test(r.title) && r.links?.length);
    assert.ok(top8?.links.every((l) => l.u.startsWith('https://www.start.gg/')), file);
    const characters = Object.entries(info).filter(([key]) => key.startsWith('c:'));
    assert.ok(characters.length > 0, file);
    for (const [, c] of characters) {
      const size = Number(c.items[1].match(/^(\d+)/)[1]);
      assert.equal(c.items.length - 2, size, `${file}: ${c.title}`);
      assert.ok(c.html.includes('https://www.start.gg/'));
    }
  }
});

test('each year\'s champion cells open who won and which tournaments', () => {
  for (const [file, prefix] of [['monday-night-smashball/index.html', 'y:'], ['ub-smash-royale/index.html', 'ya:'], ['ub-smash-royale/melee.html', 'ya:']]) {
    const page = html(file);
    const info = popups(page);
    const distinct = [...page.matchAll(new RegExp(`data-k="champs:${prefix}(\\d+)">(\\d+)<`, 'g'))];
    assert.ok(distinct.length > 0, file);
    for (const [, year, value] of distinct) {
      const { links } = info[`champs:${prefix}${year}`];
      // one group per champion, each saying how many it holds
      const groups = new Map();
      for (const link of links) groups.set(link.g, (groups.get(link.g) ?? 0) + 1);
      assert.equal(groups.size, Number(value), `${file} ${year}`);
      for (const [label, wins] of groups) assert.match(label, new RegExp(` · ${wins} wins?$`), `${file} ${year}`);
      assert.ok(links.every((link) => link.u.startsWith('https://www.start.gg/tournament/')));
    }
    const tops = [...page.matchAll(new RegExp(`data-k="top:${prefix}(\\d+)">([^<]+) \\((\\d+)\\)<`, 'g'))];
    assert.ok(tops.length > 0, file);
    for (const [, year, tag, wins] of tops) {
      const entry = info[`top:${prefix}${year}`];
      // the popup is the same people and count the cell names, everyone level when it's a tie
      const people = new Set(entry.links.map((link) => link.g ?? tag));
      assert.equal(entry.links.length, Number(wins) * people.size, `${file} ${year}`);
      if (people.size === 1) assert.ok(entry.title.startsWith(tag.replaceAll('&amp;', '&')), `${file} ${year}: ${entry.title}`);
      else assert.match(entry.title, new RegExp(`^${people.size} players tied · ${wins} tournament wins? each in `), `${file} ${year}`);
    }
  }
});

test('numbers that stand for a list open a list that long', () => {
  const lengthOf = (entry) => entry.links?.length ?? entry.items.filter((item) => !item.startsWith('<small>')).length;
  for (const file of ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/royale.html', 'ub-smash-royale/melee.html']) {
    const page = html(file);
    const info = popups(page);
    const cells = [...page.matchAll(/data-k="((?:ret:[a-z]+|reached|run|nw|m|y|ya):[^"]*)">([\d,]+)</g)];
    for (const kind of ['ret:active', 'ret:new', 'ret:retained', 'reached:', 'nw:', 'm:']) assert.ok(cells.some((m) => m[1].startsWith(kind)), `${file}: ${kind}`);
    for (const [, key, value] of cells) {
      assert.ok(info[key], `${file}: ${key}`);
      assert.equal(lengthOf(info[key]), Number(value.replaceAll(',', '')), `${file}: ${info[key].title}`);
    }
    // who came on a date, saying so when start.gg's own number differs from the saved lists
    const dates = [...page.matchAll(/data-k="(att:[^"]+)">(\d+)</g)];
    assert.ok(dates.length >= 10, file);
    for (const [, key, value] of dates) {
      const entry = info[key];
      assert.ok(entry.items.length > 0, `${file}: ${key}`);
      if (lengthOf(entry) !== Number(value)) assert.match(entry.items[0], /^<small>The number in the table is/, `${file}: ${key}`);
    }
  }
  // the all-of-UB page has its numbered runs and venues too
  const page = html('ub-smash-royale/index.html');
  const info = popups(page);
  const runs = [...page.matchAll(/data-k="(run:\d+)">(\d+)</g)];
  assert.ok(runs.length > 1);
  for (const [, key, value] of runs) assert.equal(info[key].links.length, Number(value), key);
  for (const [, key, value] of page.matchAll(/<td><button[^>]*data-k="(v:[^"]+)">[^<]+<\/button><\/td><td><button[^>]*data-k="v:[^"]+">(\d+)</g)) {
    assert.ok(info[key], key);
    assert.ok(info[key].links.length >= Number(value), key);
  }
});

test('the history box runs tighter than other cards, keeping its bars easy to click', () => {
  const page = html('ub-smash-royale/index.html');
  for (const rule of ['#runs h3{margin:10px 0 4px}', '#runs th,#runs td{padding:1px 6px}', '#runs .bar{margin:0 0 2px}']) assert.ok(page.includes(rule), rule);
  assert.ok(page.includes('.bar-h{position:absolute') && page.includes('width:max(var(--w),var(--hit,44px))'), 'bars keep their wide click area');
});

test('both blocks of running numbers share one look', () => {
  const page = html('ub-smash-royale/index.html');
  assert.match(page, /<dl id="runs-tally" class="tally">/);
  assert.match(page, /<dl id="att-tally" class="tally">/);
  assert.ok(page.includes('.tally dd{font-size:18px;margin:0;'), 'values line up under their labels');
});

test('nothing behind a popup scrolls, and its own list stops at its end', () => {
  const page = html('ub-smash-royale/index.html');
  assert.match(page, /html\.popup-open,html\.popup-open body\{overflow:hidden\}/);
  assert.match(page, /#winmodal>div\{overscroll-behavior:contain/);
  assert.match(page, /classList\.add\('popup-open'\)/);
  assert.match(page, /classList\.remove\('popup-open'\)/);
  const hub = html('web/styles.css');
  assert.match(hub, /html:has\(dialog\[open\]\)\{overflow:hidden\}/);
  assert.match(hub, /dialog\{overscroll-behavior:contain\}/);
});

test('the winners table ends at the most used character', () => {
  const head = html('ub-smash-royale/index.html').match(/id="winners-tbl"[^>]*><tr>(.*?)<\/tr>/)?.[1] ?? '';
  assert.match(head, /Most used character<\/th>$/);
  assert.doesNotMatch(head, /Aliases/);
});

test('every source list has as many links as the number that opens it', () => {
  for (const file of ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/royale.html']) {
    const page = html(file);
    const info = popups(page);
    for (const [, key, value] of page.matchAll(/data-k="((?:h2h|side\d+|melee|red|x):[^"]*)">(\d+)</g)) {
      const entry = info[key.replaceAll('&amp;', '&').replaceAll('&quot;', '"')];
      assert.ok(entry, `${file}: ${key}`);
      assert.equal((entry.links ?? entry.sets).length, Number(value), `${file}: ${entry.title}`);
    }
    // the fixed top-ten table keeps source lists for each displayed pair
    assert.match(page, /data-k="h2h:rivals-tbl:/, file);
    assert.doesNotMatch(page, /data-k="h2h:rivals-sample-tbl:/, file);
  }
});

test('set links go under the event path, since start.gg sends a bare set link to a 404', () => {
  for (const file of ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/melee.html']) {
    const page = html(file);
    assert.doesNotMatch(page, /start\.gg\/set\//, file);
    const sets = Object.values(popups(page)).flatMap((entry) => entry.sets ?? []);
    assert.ok(sets.length > 0, file);
    for (const s of sets) {
      assert.match(s.u, /^https:\/\/www\.start\.gg\/tournament\/[^/]+\/event\/[^/]+$/, `${file}: ${s.n}`);
      assert.ok(s.id, `${file}: ${s.n}`);
    }
  }
  assert.doesNotMatch(html('web/app.js'), /start\.gg\/set\//);
  assert.doesNotMatch(html('web/data/buffalo.json'), /start\.gg\/set\//);
});

test('no download or popup carries a tier, a podium or a title field', () => {
  const words = /"[^"]*(?:tier|loyal|podium|titles?)[^"]*"\s*:/i;
  for (const dir of ['monday-night-smashball/data', 'monday-night-smashball/data/melee', 'ub-smash-royale/data', 'ub-smash-royale/data/all', 'ub-smash-royale/data/melee']) {
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const fields = html(`${dir}/${file}`).match(new RegExp(words.source, 'gi')) ?? [];
      // popups have a title of their own, and global-upsets.json and doubles.json are about sets, not this
      assert.deepEqual(fields.filter((f) => !/"title"/i.test(f)), [], `${dir}/${file}`);
    }
    assert.ok(!readdirSync(dir).some((name) => name.startsWith('podium')), dir);
  }
  for (const stale of ['ub-smash-royale/data/x', 'ub-smash-royale/data/one-offs-test']) assert.ok(!existsSync(stale), stale);
});

test('both view rows have their own label', () => {
  const page = html('ub-smash-royale/index.html');
  const labels = [...page.matchAll(/class="viewlabel">([^<]*)</g)].map((m) => m[1]);
  assert.equal(new Set(labels).size, labels.length, labels.join());
  assert.deepEqual(labels.slice(0, 2), ['Events', 'Weeks']);
});

test('series pages do not rank players by top-eight finishes without a win', () => {
  for (const dir of ['monday-night-smashball', 'ub-smash-royale']) {
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.html'))) {
      assert.doesNotMatch(html(`${dir}/${file}`), /Most top-8 finishes without a tournament win/i, `${dir}/${file}`);
    }
  }
});

test('series pages omit the yearly top-eight rate and last-ten-events form tables', () => {
  for (const dir of ['monday-night-smashball', 'ub-smash-royale']) {
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.html'))) {
      assert.doesNotMatch(html(`${dir}/${file}`), /<h3>Top-8 rate by |<h3>Form: the last /, `${dir}/${file}`);
    }
  }
});

test('series pages omit the most-lopsided matchup table', () => {
  for (const dir of ['monday-night-smashball', 'ub-smash-royale']) {
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.html'))) {
      assert.doesNotMatch(html(`${dir}/${file}`), /<h3>Most lopsided \(10\+ games\)<\/h3>/, `${dir}/${file}`);
    }
  }
});
