// usage: node --env-file=.env series/backfill-game.mjs [--icons]
// saves the games in a series' extraGames that nothing has asked start.gg about yet. the refresh does the same for new nights.
// --icons also fetches each game's character icons into series/shared/char-icons, once
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query, setRequestGap } from '../src/startgg/queue.js';
import { readJSON, writeAtomic } from './shared/files.mjs';
import { scrapeExtraGame } from './shared/nights.mjs';
import { asScript } from './shared/script.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const fileName = (id, name) => `${id}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '')}.png`;

async function fetchIcons(root, { id, name: game }) {
  const icons = path.join(root, 'series/shared/char-icons');
  const indexFile = path.join(root, 'series/shared/char-icons.json');
  const data = await query(`query Roster { videogame(id: ${Number(id)}) { characters { name images { url type } } } }`);
  const characters = data?.videogame?.characters ?? [];
  const index = readJSON(indexFile, {});
  mkdirSync(icons, { recursive: true });
  for (const { name, images } of characters) {
    const file = fileName(id, name);
    if (!existsSync(path.join(icons, file))) {
      const url = (images ?? []).find((image) => image.type === 'stockIcon')?.url ?? images?.[0]?.url;
      if (!url || !/^https:\/\/images\.start\.gg\//.test(url)) { console.log(`no icon for ${name}`); continue; }
      const res = await fetch(url);
      if (!res.ok) { console.log(`no icon for ${name}: ${res.status}`); continue; }
      writeFileSync(path.join(icons, file), Buffer.from(await res.arrayBuffer()));
    }
    index[`${game}|${name}`] = file;
  }
  writeAtomic(indexFile, `${JSON.stringify(index, null, 2)}\n`);
  console.log(`${game} roster (${characters.length}): ${JSON.stringify(characters.map((each) => each.name))}`);
}

export async function backfillGames(root = ROOT, args = []) {
  for (const reg of Object.values(readJSON(path.join(root, 'series/series.json'), {}))) for (const game of reg.extraGames ?? []) {
    if (args.includes('--icons')) await fetchIcons(root, game);
    const { checked, brackets } = await scrapeExtraGame(path.join(root, reg.researchDir), game, { onEvent: ({ name, played }) => { if (!played) console.log(`no sets played: ${name}`); } });
    console.log(`${game.name}: ${checked} checked, ${brackets} saved`);
  }
}

export function run(args, root = ROOT) {
  setRequestGap(900);
  return backfillGames(root, args);
}

asScript(import.meta.url, run);
