import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { characterCoverage, firstTournamentWins } from '../series/shared/compute.mjs';
import { coverageNote } from '../series/shared/page.mjs';
import { loadPlayerAliases } from '../series/shared/players.mjs';

const html = (name) => readFileSync(name, 'utf8');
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

test('character coverage uses scored games and completed sets as explicit denominators', () => {
  const sets = Array.from({ length: 15 }, (_, i) => ({ id: i + 1, wScore: 2, lScore: i < 10 ? 1 : 0 }));
  const games = [1, 1, 1, 2, 2, 2, 3, 3].map((setId) => ({ setId, wChar: 'Fox', lChar: 'Mario' }));
  const coverage = characterCoverage([{ sets, games }]);
  assert.equal(coverage.gamePercent, 20);
  assert.equal(coverage.setPercent, 20);
  const note = coverageNote(coverage);
  assert.match(note, /20\.0%.*8 of 40 scored games/);
  assert.match(note, /20\.0%.*3 of 15 sets/);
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
    assert.ok(players.slice(1).every((item) => /data-k="e:/.test(item)), file);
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
