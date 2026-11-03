// usage: node --env-file=.env series/backfill-game.mjs [--icons]
// saves the games in a series' extraGames that nothing has asked start.gg about yet. the refresh does the same for new nights.
// --icons also fetches each game's character icons into series/shared/char-icons, once
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query, setRequestGap } from '../src/startgg/queue.js';
import { scrapeExtraGame } from './shared/nights.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REG = JSON.parse(readFileSync(path.join(ROOT, 'series/series.json'), 'utf8'));
const ICONS = path.join(ROOT, 'series/shared/char-icons');
const INDEX = path.join(ROOT, 'series/shared/char-icons.json');
const fileName = (id, name) => `${id}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '')}.png`;

async function fetchIcons({ id, name: game }) {
  const data = await query(`query Roster { videogame(id: ${Number(id)}) { characters { name images { url type } } } }`);
  const characters = data?.videogame?.characters ?? [];
  const index = JSON.parse(readFileSync(INDEX, 'utf8'));
  mkdirSync(ICONS, { recursive: true });
  for (const { name, images } of characters) {
    const file = fileName(id, name);
    if (!existsSync(path.join(ICONS, file))) {
      const url = (images ?? []).find((image) => image.type === 'stockIcon')?.url ?? images?.[0]?.url;
      if (!url || !/^https:\/\/images\.start\.gg\//.test(url)) { console.log(`no icon for ${name}`); continue; }
      const res = await fetch(url);
      if (!res.ok) { console.log(`no icon for ${name}: ${res.status}`); continue; }
      writeFileSync(path.join(ICONS, file), Buffer.from(await res.arrayBuffer()));
    }
    index[`${game}|${name}`] = file;
  }
  writeFileSync(INDEX, JSON.stringify(index, null, 2) + '\n');
  console.log(`${game} roster (${characters.length}): ${JSON.stringify(characters.map((each) => each.name))}`);
}

setRequestGap(900);
for (const reg of Object.values(REG)) for (const game of reg.extraGames ?? []) {
  if (process.argv.includes('--icons')) await fetchIcons(game);
  const { checked, brackets } = await scrapeExtraGame(path.join(ROOT, reg.researchDir), game, { onEvent: ({ name, played }) => { if (!played) console.log(`no sets played: ${name}`); } });
  console.log(`${game.name}: ${checked} checked, ${brackets} saved`);
}
