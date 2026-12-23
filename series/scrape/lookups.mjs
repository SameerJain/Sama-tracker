// one small thing about a lot of players or tournaments, many to a request, for the backfills
import { aliases, chunk, query, setRequestGap } from '../../src/startgg/queue.js';

// the backfills ask slower than the refresh does, since the live bot shares the token
export const REQUEST_GAP = 1500;

// the bot's own request queue, with every request from here on this many ms apart
export function startggEvery(gap = REQUEST_GAP) {
  setRequestGap(gap);
  return { aliases, query };
}

// goes through a list one at a time and saves every few, so a run that stops loses a few at most
export async function workThrough(todo, saveEvery, save, work) {
  for (const [i, each] of todo.entries()) {
    await work(each, i + 1);
    if ((i + 1) % saveEvery === 0) save();
  }
  if (todo.length) save();
}

// save gets each request's answers as [id, answer] pairs, and how many ids are done, before the next request goes out, so a
// run that stops loses one request at most. an id missing from a reply isn't one start.gg has nothing on, so it stops the run
export async function lookUpMany(ids, { api, size, name, field, body }, save) {
  const prefix = field[0];
  for (const [i, group] of chunk(ids, size).entries()) {
    const data = await api.query(`query ${name} { ${api.aliases(group, prefix, field, body)} }`);
    const answers = group.map((id) => {
      const answer = data?.[prefix + id];
      if (answer === undefined) throw new Error(`missing ${field} response for ${id}`);
      if (answer?.id != null && String(answer.id) !== id) throw new Error(`wrong ${field} response for ${id}`);
      return [id, answer];
    });
    save(answers, Math.min((i + 1) * size, ids.length));
  }
}
