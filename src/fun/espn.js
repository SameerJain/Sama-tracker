import { DAY } from '../time.js';

// Both Buffalo schedules use ESPN's site.web host. site.api returns 403 from the bot's host.
const league = (team) => `https://site.web.api.espn.com/apis/site/v2/sports/${team === 'sabres' ? 'hockey/nhl' : 'football/nfl'}`;

// ESPN labels an NHL season by the year it ends and an NFL season by the year it starts.
export function seasonYear(date, team) {
  const year = date.getUTCFullYear();
  if (team === 'sabres') return date.getUTCMonth() >= 6 ? year + 1 : year;
  return date.getUTCMonth() <= 1 ? year - 1 : year;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Sama-tracker' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`ESPN returned ${res.status}`);
  return res.json();
}

// Keep Buffalo first even when they play away.
export function toGame(event) {
  const comp = event.competitions?.[0] ?? {};
  const sides = comp.competitors ?? [];
  const buffalo = sides.find((side) => side.team?.abbreviation === 'BUF');
  const opp = sides.find((side) => side.team?.abbreviation && side.team.abbreviation !== 'BUF');
  const date = Date.parse(event.date);
  if (!buffalo || !opp || !Number.isFinite(date)) return null;
  const buffaloScore = Number(buffalo.score?.displayValue);
  const oppScore = Number(opp.score?.displayValue);
  const record = (side) => side.record?.find((each) => each.type === 'total')?.displayValue ?? null;
  const link = event.links?.find((each) => each.rel?.includes('summary') && each.href?.startsWith('https://www.espn.com'))?.href;
  return {
    id: String(event.id),
    date: Math.floor(date / 1000),
    week: event.week?.text ?? '',
    finish: comp.status?.type?.shortDetail?.split('/')[1],
    completed: comp.status?.type?.completed === true,
    buffaloScore: Number.isFinite(buffaloScore) ? buffaloScore : null,
    oppScore: Number.isFinite(oppScore) ? oppScore : null,
    won: buffalo.winner ?? (Number.isFinite(buffaloScore) && Number.isFinite(oppScore) ? buffaloScore > oppScore : null),
    buffaloRecord: record(buffalo),
    opponent: {
      abbreviation: opp.team.abbreviation,
      displayName: opp.team.displayName,
      logo: opp.team.logos?.[0]?.href ?? null,
      record: record(opp),
    },
    venue: comp.venue?.fullName ?? null,
    attendance: comp.attendance ?? null,
    url: link ?? null,
  };
}

// A stale postponed game must not hide the next game on the schedule.
export async function getScheduleState(team, now = Date.now() / 1000) {
  const date = new Date(now * 1000);
  const url = `${league(team)}/teams/BUF/schedule?season=${seasonYear(date, team)}`;
  const schedule = await getJson(url);
  const events = [...(schedule.events ?? [])];
  // ESPN keeps the Stanley Cup playoffs on a separate schedule.
  if (team === 'sabres' && date.getUTCMonth() >= 3 && date.getUTCMonth() <= 5) {
    const playoffs = await getJson(`${url}&seasontype=3`);
    events.push(...(playoffs.events ?? []));
  }
  const games = events.map(toGame).filter(Boolean);
  const finals = games.filter((game) => game.completed && game.buffaloScore != null && game.oppScore != null);
  const nextDate = games.filter((game) => !game.completed && game.date > now - DAY).map((game) => game.date).sort((a, b) => a - b)[0] ?? null;
  return { finals: finals.sort((a, b) => a.date - b.date), nextDate };
}

// The final score still stands if ESPN has no box score yet.
export async function getDetails(team, id) {
  const data = await getJson(`${league(team)}/summary?event=${id}`);
  const comp = data.header?.competitions?.[0] ?? {};
  const lines = {};
  for (const side of comp.competitors ?? []) {
    lines[side.team?.abbreviation] = (side.linescores ?? []).map((period) => period.displayValue);
  }
  const stats = {};
  for (const side of data.boxscore?.teams ?? []) {
    const get = (name) => side.statistics?.find((each) => each.name === name)?.displayValue ?? null;
    stats[side.team?.abbreviation] = team === 'sabres'
      ? { shots: get('shotsTotal'), hits: get('hits') }
      : { yards: get('totalYards'), turnovers: get('turnovers') };
  }
  return { lines, stats };
}
