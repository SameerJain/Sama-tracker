// the bars a page and its images/ files both draw, as the items hbars and barList take
import { charHead } from './page.mjs';

export const seasonBars = ({ season }) => season.map(({ month, short, tournaments, avgAttendees }) => ({
  label: short, value: avgAttendees ?? 0, color: tournaments ? '#4c78a8' : '#cccccc',
  shown: avgAttendees ? avgAttendees.toFixed(1) : '—', key: `m:${month}`,
}));

const winBars = (color, prefix) => (winners) => winners.filter((winner) => winner.wins)
  .map(({ id, tag, wins }) => ({ label: tag, value: wins, color, key: `${prefix}:${id}` }));
export const winnerBars = winBars('#54a24b', 'p1');
export const redemptionBars = winBars('#8c564b', 'r');

export const attendedBars = ({ entered }) => entered.map(({ id, tag, events }) => ({
  label: tag, value: events, color: '#e377c2', key: `e:${id}`,
}));

export const histogramBars = ({ histogram }) => histogram.map(({ label, players }, i) => ({
  label: `${label} ${label === '1' ? 'event' : 'events'}`, value: players, color: '#4c78a8', key: `h:${i}`,
}));

export const newcomerBars = (years) => years.map(({ year, first }) => ({
  label: String(year), value: first, color: '#9467bd', key: `nw:${year}`,
}));
export const eventBars = (years, prefix) => years.map(({ key, year, editions }) => ({
  label: year, value: editions, color: '#72b7b2', key: prefix + key,
}));

export const gamesBars = ({ game, characters }) => characters.map(({ name, games }) => ({
  label: name, value: games, color: '#4c78a8', key: `c:${name}`, icon: charHead(game, name),
}));

// characters with fewer games than this stay out of the winrate chart: a 3-0 character would top it on noise
export const MIN_CHAR_GAMES = 20;
export const winrateBars = ({ game, characters }) => characters.filter(({ games }) => games >= MIN_CHAR_GAMES)
  .sort((a, b) => b.winrate - a.winrate || b.games - a.games)
  .map(({ name, games, winrate }) => ({
    label: name, value: Math.round(winrate * 1000) / 10, color: '#eeca3b', key: `c:${name}`, icon: charHead(game, name), games,
  }));
