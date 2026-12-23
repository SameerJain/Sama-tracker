import { markup } from '../markup.js';
import { facts, folded, mute, plural, section, table } from '../parts.js';

// rounded down, so one failure never reads as 100%
const percent = (share) => `${Math.floor(share * 1000) / 10}%`;
const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
const dollars = (cost) => (cost > 0 && cost < 0.01 ? 'Under $0.01' : `$${cost.toFixed(2)}`);
const online = (share) => (share === null ? mute('Not counted') : percent(share));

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
    ['Uptime', online(usage.uptime)],
    ['start.gg rate limits', plural(usage.limited, 'time')],
    ['AI cost', aiCost(usage)],
  );

export function usageTotals({ snap: { usage } }) {
  const commands = usage.commands.map(({ name, runs, failed, ms, requests }) => [
    markup`<code>${name}</code>`,
    runs,
    percent(1 - failed / runs),
    seconds(ms / runs),
    (requests / runs).toFixed(1),
  ]);
  const days = usage.days.map((each) => [each.day, each.runs, each.people, online(each.uptime), each.limited, dollars(each.cost)]);
  return section(
    'Usage',
    markup`The last 30 days, as totals only. Your own commands and anything run on this page don't count.
      Uptime, rate limits and AI cost cover every server.`,
    markup`
      ${totals(usage)}
      ${table(['Command', 'Runs', 'Worked', 'Average time', 'start.gg requests each'], commands, 'Nothing run yet.')}
      ${usage.others > 0 && markup`<p class="mute">And ${plural(usage.others, 'more command')}.</p>`}
      ${folded('Day by day', table(['Day', 'Commands', 'People', 'Uptime', 'Rate limits', 'AI cost'], days))}`,
  );
}
