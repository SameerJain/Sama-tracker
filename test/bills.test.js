import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-bills-'));
process.env.STATE_DIR = directory;
// the fun posts would call Claude on import
delete process.env.ANTHROPIC_API_KEY;
const { state } = await import('../src/store.js');
const espn = await import('../src/espn.js');
const embeds = await import('../src/embeds/index.js');
const { postGameResults, gameDelay, SPORTS_BASELINE_HOURS, health } = await import('../src/tracker.js');
const { messageSettings } = await import('../src/message-settings.js');
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

const date = '2026-10-18T20:25Z';
const unix = Math.floor(Date.parse(date) / 1000);

function side(abbr, name, score, winner, record, logo) {
  return {
    team: { abbreviation: abbr, displayName: name, logos: [{ href: logo }] },
    score: score == null ? {} : { displayValue: String(score) },
    winner,
    record: [{ type: 'total', displayValue: record }],
  };
}

function event({ id = '1', completed = true, billsScore = 33, oppScore = 30, winner = true } = {}) {
  return {
    id, date, week: { text: 'Week 6' },
    competitions: [{
      status: { type: { completed } },
      venue: { fullName: 'Allegiant Stadium' },
      attendance: 62618,
      competitors: [
        side('LV', 'Las Vegas Raiders', oppScore, !winner, '3-3', 'https://images.example/lv.png'),
        side('BUF', 'Buffalo Bills', billsScore, winner, '5-1', 'https://images.example/buf.png'),
      ],
    }],
    links: [{ rel: ['summary', 'desktop', 'event'], href: `https://www.espn.com/nfl/game/_/gameId/${id}/bills-raiders` }],
  };
}

const summary = {
  header: { competitions: [{ competitors: [
    { team: { abbreviation: 'BUF' }, linescores: [{ displayValue: '3' }, { displayValue: '10' }, { displayValue: '10' }, { displayValue: '10' }] },
    { team: { abbreviation: 'LV' }, linescores: [{ displayValue: '7' }, { displayValue: '6' }, { displayValue: '0' }, { displayValue: '17' }] },
  ] }] },
  boxscore: { teams: [
    { team: { abbreviation: 'BUF' }, statistics: [{ name: 'totalYards', displayValue: '345' }, { name: 'turnovers', displayValue: '0' }] },
    { team: { abbreviation: 'LV' }, statistics: [{ name: 'totalYards', displayValue: '378' }, { name: 'turnovers', displayValue: '1' }] },
  ] },
};

let scheduled = [];
let detailsFail = false;

globalThis.fetch = async (url) => {
  if (String(url).includes('/summary?event=')) {
    if (detailsFail) throw new Error('ESPN down');
    return { ok: true, json: async () => summary };
  }
  assert.match(String(url), /site\.web\.api\.espn\.com/);
  return { ok: true, json: async () => ({ events: scheduled }) };
};

function channel() {
  const sent = [];
  return { sent, send: async (message) => { sent.push(message); return { id: '1' }; } };
}

beforeEach(() => {
  scheduled = [];
  detailsFail = false;
  Object.assign(state, { messages: {}, billsPosted: [], billsSent: [], sabresPosted: [], sabresSent: [] });
  health.billsError = null;
});

test('the season year stays on last year through February', () => {
  assert.equal(espn.seasonYear(new Date('2026-10-18T00:00:00Z')), 2026);
  assert.equal(espn.seasonYear(new Date('2027-01-15T00:00:00Z')), 2026);
  assert.equal(espn.seasonYear(new Date('2026-09-01T00:00:00Z')), 2026);
});

test('schedule games keep Buffalo first with the other team and records', () => {
  const game = espn.toGame(event());
  assert.equal(game.id, '1');
  assert.equal(game.date, unix);
  assert.equal(game.week, 'Week 6');
  assert.equal(game.buffaloScore, 33);
  assert.equal(game.oppScore, 30);
  assert.equal(game.won, true);
  assert.equal(game.opponent.abbreviation, 'LV');
  assert.equal(game.opponent.logo, 'https://images.example/lv.png');
  assert.equal(game.buffaloRecord, '5-1');
  assert.equal(game.opponent.record, '3-3');

  const loss = espn.toGame(event({ billsScore: 20, oppScore: 27, winner: false }));
  assert.equal(loss.won, false);
  assert.equal(espn.toGame({ competitions: [] }), null);
});

test('only completed games with a score count as finals', async () => {
  scheduled = [event({ id: '1' }), event({ id: '2', completed: false, billsScore: null, oppScore: null }), event({ id: '3', billsScore: 20, oppScore: 27, winner: false })];
  assert.deepEqual((await espn.getScheduleState('bills')).finals.map((game) => game.id), ['1', '3']);
});

test('the final card is green for a win and red for a loss, with the other team\'s logo', () => {
  const win = embeds.gameFinal('bills', espn.toGame(event()), { lines: { BUF: ['3', '10'], LV: ['7', '6'] }, stats: { BUF: { yards: '345', turnovers: '0' }, LV: { yards: '378', turnovers: '1' } } });
  assert.match(win.data.title, /^Bills final · Bills 33.*Raiders 30/);
  assert.equal(win.data.color, 0x22c55e);
  assert.equal(win.data.thumbnail.url, 'https://images.example/lv.png');
  assert.match(win.data.description, /Bills win.*Week 6.*Allegiant Stadium/);
  assert.match(win.data.description, /5-1.*3-3/);
  assert.match(win.data.description, /By quarter.*BUF 3-10.*LV 7-6/);
  assert.match(win.data.description, /Yards.*BUF 345.*378/);
  assert.match(win.data.footer.text, /ESPN/);

  const loss = embeds.gameFinal('bills', espn.toGame(event({ billsScore: 20, oppScore: 27, winner: false })));
  assert.equal(loss.data.color, 0xef4444);
  assert.match(loss.data.title, /Bills 20.*Raiders 27/);
});

test('a new final posts once in the channel with no pings', async () => {
  scheduled = [event({ id: '1' })];
  state.messages = { bills: true };
  const posts = channel();
  await postGameResults('bills', posts);
  assert.equal(posts.sent.length, 1);
  assert.deepEqual(posts.sent[0].allowedMentions, { parse: [] });
  assert.match(JSON.stringify(posts.sent[0].embeds), /Bills 33.*Raiders 30/);
  assert.deepEqual(state.billsPosted, ['1']);

  await postGameResults('bills', posts);
  assert.equal(posts.sent.length, 1, 'already posted, so nothing new');
});

test('finals while the switch is off stay skipped after it turns back on', async () => {
  scheduled = [event({ id: '1' })];
  state.messages = { bills: false };
  const posts = channel();
  await postGameResults('bills', posts);
  assert.equal(posts.sent.length, 0);
  assert.deepEqual(state.billsPosted, ['1']);

  // turned on more than 12 hours after kickoff
  state.messages = { bills: true, enabledAt: { bills: unix + 13 * 3600 } };
  scheduled = [event({ id: '2' })];
  await postGameResults('bills', posts);
  assert.equal(posts.sent.length, 0, 'came due while off');
  assert.deepEqual(state.billsPosted, ['1', '2']);
});

test('a final skipped while the switch was off still posts once, when it\'s turned on within 12 hours of kickoff', async () => {
  const kickoff = new Date(Date.now() - 4 * 3600 * 1000).toISOString();
  scheduled = [{ ...event({ id: '7' }), date: kickoff }];
  state.messages = { bills: false };
  const posts = channel();
  await postGameResults('bills', posts);
  assert.equal(posts.sent.length, 0);
  assert.deepEqual(state.billsPosted, ['7']);

  state.messages = { bills: true, enabledAt: { bills: Math.floor(Date.now() / 1000) } };
  await postGameResults('bills', posts);
  assert.equal(posts.sent.length, 1);
  assert.deepEqual(state.billsSent, ['7']);
  await postGameResults('bills', posts);
  assert.equal(posts.sent.length, 1, 'only once');
});

test('bills finals start off server-wide', () => {
  state.messages = {};
  assert.equal(messageSettings().bills, false);
});

test('a final still posts its score when the details request fails', async () => {
  scheduled = [event({ id: '1' })];
  state.messages = { bills: true };
  detailsFail = true;
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const posts = channel();
    await postGameResults('bills', posts);
    assert.equal(posts.sent.length, 1);
    assert.match(JSON.stringify(posts.sent[0].embeds), /Bills 33.*Raiders 30/);
    assert.ok(errors.some((each) => each.includes('bills details')));
  } finally {
    console.error = originalError;
  }
});

test('an ESPN outage keeps old posts and shows on health', async () => {
  state.messages = { bills: true };
  state.billsPosted = ['1'];
  globalThis.fetch = async () => ({ ok: false, status: 500 });
  try {
    // tried again soon, since a day's wait could skip a whole game
    assert.equal(await postGameResults('bills', channel()), 5 * 60 * 1000);
    assert.match(health.billsError, /ESPN returned 500/);
    assert.deepEqual(state.billsPosted, ['1']);
  } finally {
    globalThis.fetch = async (url) => {
      if (String(url).includes('/summary?event=')) return { ok: true, json: async () => summary };
      return { ok: true, json: async () => ({ events: scheduled }) };
    };
  }
});

// ESPN's api isn't documented, so it can answer with a web page, or with games missing half their fields
test('a web page instead of the schedule, or games missing their fields, posts nothing and tries again soon', async () => {
  state.messages = { bills: true };
  state.billsPosted = [];
  const posts = channel();
  globalThis.fetch = async () => ({ ok: true, json: async () => { throw new SyntaxError('Unexpected token < in JSON'); } });
  try {
    assert.equal(await postGameResults('bills', posts), 5 * 60 * 1000);
    assert.match(health.billsError, /Unexpected token/);
    scheduled = [
      { id: 'x1' },
      { id: 'x2', competitions: [{ competitors: [{ team: { abbreviation: 'BUF' } }] }] },
      { ...event({ id: 'x3' }), date: 'not a date' },
      { ...event({ id: 'x4', completed: false, billsScore: null, oppScore: null, winner: null }), date: 'not a date' },
    ];
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ events: scheduled }) });
    assert.equal(await postGameResults('bills', posts), SPORTS_BASELINE_HOURS * 60 * 60 * 1000);
    assert.equal(posts.sent.length, 0);
    assert.equal(health.billsError, null);
  } finally {
    globalThis.fetch = async (url) => {
      if (String(url).includes('/summary?event=')) return { ok: true, json: async () => summary };
      return { ok: true, json: async () => ({ events: scheduled }) };
    };
  }
});

test('the schedule state carries the next kickoff with the finals', async () => {
  scheduled = [event({ id: '1' }), event({ id: '2', completed: false, billsScore: null, oppScore: null, winner: null })];
  const { finals, nextDate } = await espn.getScheduleState('bills', unix - 60);
  assert.deepEqual(finals.map((game) => game.id), ['1']);
  assert.equal(nextDate, unix);
});

// ESPN can leave a canceled or postponed game unfinished for the rest of the season, which held every later game
// to the daily check
test('a game a day past its kickoff and still not final isn\'t the next one', async () => {
  const unplayed = { completed: false, billsScore: null, oppScore: null, winner: null };
  const later = new Date((unix + 7 * 24 * 60 * 60) * 1000).toISOString();
  scheduled = [{ ...event({ id: '1', ...unplayed }) }, { ...event({ id: '2', ...unplayed }), date: later }];
  assert.equal((await espn.getScheduleState('bills', unix + 6 * 60 * 60)).nextDate, unix);
  assert.equal((await espn.getScheduleState('bills', unix + 25 * 60 * 60)).nextDate, unix + 7 * 24 * 60 * 60);
});

test('game day polls every 5 minutes, otherwise daily', () => {
  const day = 24 * 60 * 60;
  const baseline = SPORTS_BASELINE_HOURS * 60 * 60 * 1000;
  const gameday = 5 * 60 * 1000;
  const kickoff = 1_000_000;
  assert.equal(gameDelay(null, kickoff), baseline);
  assert.equal(gameDelay(kickoff + 2 * day, kickoff), baseline);
  assert.equal(gameDelay(kickoff, kickoff - 30 * 60), gameday);
  assert.equal(gameDelay(kickoff, kickoff + 4 * 60 * 60), gameday);
  assert.equal(gameDelay(kickoff, kickoff + 9 * 60 * 60), baseline);
});

// a check the morning before a 1pm game used to sleep a whole day, past the game, and post the final the next morning
test('a game less than a day off wakes the check when its window opens, not a day later', () => {
  const hour = 60 * 60;
  const kickoff = 1_000_000;
  assert.equal(gameDelay(kickoff, kickoff - 20 * hour), 19 * hour * 1000);
  assert.equal(gameDelay(kickoff, kickoff - hour - 60), 60 * 1000);
});

test('the next check is tight when a game is near and daily otherwise', async () => {
  state.messages = { bills: true };
  const baseline = SPORTS_BASELINE_HOURS * 60 * 60 * 1000;
  // no game left on the schedule
  scheduled = [event({ id: '1' })];
  assert.equal(await postGameResults('bills', channel()), baseline);
  // a game starting in half an hour
  const soon = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  scheduled = [{ ...event({ id: '2', completed: false, billsScore: null, oppScore: null, winner: null }), date: soon }];
  assert.equal(await postGameResults('bills', channel()), 5 * 60 * 1000);
});

function hockeyGame(id, date = new Date(Date.now() - 4 * 3600_000).toISOString()) {
  return {
    id, date, links: [{ rel: ['summary'], href: `https://www.espn.com/nhl/game/_/gameId/${id}` }],
    competitions: [{
      status: { type: { completed: true, shortDetail: 'Final/OT' } },
      venue: { fullName: 'KeyBank Center' },
      competitors: [
        side('BOS', 'Boston Bruins', 2, false, '4-3-1', 'https://images.example/bos.png'),
        side('BUF', 'Buffalo Sabres', 3, true, '5-1-2'),
      ],
    }],
  };
}

test('the Sabres schedule follows the NHL end year and includes playoff games in spring', async (t) => {
  assert.equal(espn.seasonYear(new Date('2026-10-01'), 'sabres'), 2027);
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    const events = url.endsWith('&seasontype=3') ? [hockeyGame('2', '2027-04-19')] : [hockeyGame('1', '2027-04-01')];
    return { ok: true, json: async () => ({ events }) };
  });
  const games = await espn.getScheduleState('sabres', Date.parse('2027-04-20') / 1000);
  assert.deepEqual(games.finals.map((game) => game.id), ['1', '2']);
  assert.match(urls[0], /hockey\/nhl\/teams\/BUF\/schedule\?season=2027$/);
  assert.equal(urls[1], `${urls[0]}&seasontype=3`);
});

test('Sabres post a recent overtime win once, with hockey stats and no Bills or old finals', async (t) => {
  const posts = channel();
  const old = Array.from({ length: 84 }, (_, i) => hockeyGame(`old${i}`, '2024-12-01'));
  const game = hockeyGame('7');
  const incomplete = hockeyGame('8');
  delete incomplete.competitions[0].competitors[0].score;
  state.billsSent = ['7'];
  const urls = [];
  const periods = (abbreviation, scores) => ({ team: { abbreviation }, linescores: scores.map(displayValue => ({ displayValue })) });
  const stats = (abbreviation, shots, hits) => ({
    team: { abbreviation }, statistics: [{ name: 'shotsTotal', displayValue: shots }, { name: 'hits', displayValue: hits }],
  });
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    const data = url.includes('summary') ? {
      header: { competitions: [{ competitors: [periods('BUF', ['0', '1', '1', '1']), periods('BOS', ['0', '2', '0', '0'])] }] },
      boxscore: { teams: [stats('BUF', '35', '18'), stats('BOS', '22', '14')] },
    } : { events: url.includes('seasontype=3') ? [] : [...old, game, incomplete] };
    return { ok: true, json: async () => data };
  });
  const schedules = {};
  await postGameResults('sabres', posts, schedules);
  assert.equal(posts.sent.length, 0);
  state.messages = { sabres: true, enabledAt: { sabres: Math.floor(Date.now() / 1000) } };
  await postGameResults('sabres', posts, schedules);
  await postGameResults('sabres', posts, schedules);
  assert.equal(posts.sent.length, 1);
  assert.equal(state.sabresPosted.length, 85);
  assert.deepEqual(state.sabresSent, ['7']);
  assert.deepEqual(state.billsSent, ['7']);
  assert.equal(urls.filter((url) => url.includes('summary')).length, 1);
  assert.match(urls.at(-1), /hockey\/nhl\/summary\?event=7$/);
  assert.deepEqual(posts.sent[0].allowedMentions, { parse: [] });
  const card = posts.sent[0].embeds[0].data;
  assert.equal(card.title, 'Sabres final · Sabres 3 – Boston Bruins 2');
  assert.equal(card.color, 0x22c55e);
  assert.equal(card.thumbnail.url, 'https://images.example/bos.png');
  assert.equal(card.url, game.links[0].href);
  assert.match(card.description, /Sabres win.*OT.*KeyBank Center/);
  assert.match(card.description, /By period.*BUF 0-1-1-1.*BOS 0-2-0-0/);
  assert.match(card.description, /Shots.*35.*22.*Hits.*18.*14/);
  assert.doesNotMatch(card.description, /Bills|Yards|quarter/);
  assert.ok(health.sabresCheck);
});

test('a Sabres loss retries after a failed send and skips if disabled during the box score lookup', async (t) => {
  const posts = channel();
  const game = hockeyGame('9');
  const [bruins, sabres] = game.competitions[0].competitors;
  sabres.score.displayValue = '0';
  sabres.winner = false;
  bruins.winner = true;
  scheduled = [game];
  state.messages = { sabres: true };
  t.mock.method(console, 'error', () => {});
  await postGameResults('sabres', { send: async () => { throw Error('channel offline'); } });
  assert.equal(health.sabresError, 'channel offline');
  assert.deepEqual(state.sabresSent, []);
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('summary')) state.messages.sabres = false;
    return { ok: true, json: async () => ({ events: [game] }) };
  });
  await postGameResults('sabres', posts);
  assert.deepEqual(posts.sent, []);
  t.mock.restoreAll();
  state.messages.sabres = true;
  detailsFail = true;
  await postGameResults('sabres', posts);
  assert.equal(posts.sent[0].embeds[0].data.color, 0xef4444);
  assert.match(posts.sent[0].embeds[0].data.title, /Sabres 0.*Bruins 2/);
  assert.equal(health.sabresError, null);
});
