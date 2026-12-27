import { markup } from '../markup.js';
import { facts, folded, meter, mute, plural, section, table } from '../parts.js';

// rounded down, so one failure never reads as 100%
const percent = (share) => `${Math.floor(share * 1000) / 10}%`;
const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
export const dollars = (cost) => (cost > 0 && cost < 0.01 ? 'Under $0.01' : `$${cost.toFixed(2)}`);
const online = (share) => (share === null ? mute('Not counted') : percent(share));

const totals = (usage) =>
  facts(
    [
      'People',
      markup`
    ${usage.active.today} today, ${usage.active.week} this week, ${usage.active.month} this month
    <small>${usage.returning} came back on another day</small>`,
    ],
    [
      'Commands',
      markup`${usage.runs}${
        usage.runs > 0 &&
        markup`
    <small>${percent(1 - usage.failed / usage.runs)} worked</small>`
      }`,
    ],
    usage.runs > 0 && [
      'Time to answer',
      markup`
    ${seconds(usage.ms)} on average
    <small>${usage.within === 'more' ? 'Over 1 in 20 took more than 15 minutes' : `95% within ${usage.within}s`}</small>`,
    ],
  );

// how one server uses the bot
export function serverUsage({ snap: { usage, switches } }) {
  const commands = usage.commands.map(({ name, runs, failed, ms, requests }) => [
    markup`<code>${name}</code>`,
    meter(runs, usage.commands[0].runs),
    percent(1 - failed / runs),
    seconds(ms / runs),
    (requests / runs).toFixed(1),
  ]);
  const days = usage.days.map(({ day, runs, people }) => [day, runs, people]);
  const posts = Object.entries(usage.posts).sort((a, b) => b[1] - a[1]);
  const postRows = posts.map(([type, sent]) => [switches[type], meter(sent, posts[0][1])]);
  return section(
    'The last 30 days',
    "Totals only, never who ran what. Commands run on this website don't count.",
    markup`
      ${totals(usage)}
      ${table(['Command', 'Runs', 'Worked', 'Average time', 'start.gg requests each'], commands, 'Nothing run yet.')}
      ${usage.others > 0 && markup`<p class="mute">And ${plural(usage.others, 'more command')}.</p>`}
      ${table(['Automatic post', 'Posted'], postRows, 'No automatic posts yet.')}
      ${folded('Day by day', table(['Day', 'Commands', 'People'], days))}`,
  );
}

function aiCost({ cost, models, kinds }) {
  const byModel = models.map(
    (each) => `${each.model}: ${plural(each.answers, 'answer')}, ${each.priced ? dollars(each.cost) : 'no price saved for it'}`,
  );
  const byKind = kinds.map(
    (each) => `${each.kind === 'fun' ? 'Fun posts' : 'Everything else'}: ${plural(each.answers, 'answer')}, ${dollars(each.cost)}`,
  );
  const [first, ...rest] = [...(byModel.length ? byModel : ['No answers yet']), ...byKind];
  return markup`${dollars(cost)}, estimated<small>${first}${rest.map((line) => markup`<br>${line}`)}</small>`;
}

// commands a day as columns, oldest on the left. the table under it has the same numbers
function dayColumns(days) {
  const shown = [...days].reverse();
  const busiest = shown.reduce((most, each) => (each.runs > most.runs ? each : most));
  if (!busiest.runs) return false;
  const column = ({ day, runs }, i) => {
    const height = Math.round((runs / busiest.runs) * 100);
    return markup`
      <g>
        <title>${day}: ${plural(runs, 'command')}</title>
        <rect class="slot" x="${i * 10}" width="10" height="100"/>
        <rect x="${i * 10 + 2}" y="${100 - height}" width="6" height="${height}"/>
      </g>`;
  };
  const label = `Commands a day. The most was ${busiest.runs}, on ${busiest.day}`;
  return markup`
    <figure class="columns">
      <figcaption>${label}</figcaption>
      <svg viewBox="0 0 ${shown.length * 10} 100" preserveAspectRatio="none" role="img" aria-label="${label}">${shown.map(column)}</svg>
      <p><span>${shown[0].day}</span><span>${shown.at(-1).day}</span></p>
    </figure>`;
}

// the whole bot's
export function botUsage({ snap: { usage } }) {
  const days = usage.days.map((each) => [each.day, each.runs, online(each.uptime), each.limited, dollars(each.cost)]);
  return section(
    'The last 30 days',
    'Every server together.',
    markup`
      ${facts(['Uptime', online(usage.uptime)], ['start.gg rate limits', plural(usage.limited, 'time')], ['AI cost', aiCost(usage)])}
      ${dayColumns(usage.days)}
      ${folded('Day by day', table(['Day', 'Commands', 'Uptime', 'Rate limits', 'AI cost'], days))}`,
  );
}
