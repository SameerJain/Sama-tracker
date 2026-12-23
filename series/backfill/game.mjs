// usage: node --env-file=.env series/backfill/game.mjs [--icons]
// saves the games in a series' extraGames that nothing has asked start.gg about yet. the refresh does the same for new nights.
// --icons also fetches each game's character icons into series/page/char-icons, once
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { query, setRequestGap } from '../../src/startgg/queue.js';
import { scrapeExtraGame } from '../scrape/extra-games.mjs';
import { everySeries, readJSON, ROOT, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';

// a file's bytes, or why there are none
async function fetchIcon(images) {
  const url = (images ?? []).find((image) => image.type === 'stockIcon')?.url ?? images?.[0]?.url;
  if (!url || !/^https:\/\/images\.start\.gg\//.test(url)) return {};
  const res = await fetch(url);
  return res.ok ? { bytes: Buffer.from(await res.arrayBuffer()) } : { status: res.status };
}

async function fetchIcons(root, { id, name: game }) {
  const icons = path.join(root, 'series/page/char-icons');
  const indexFile = path.join(root, 'series/page/char-icons.json');
  const data = await query(`query Roster { videogame(id: ${Number(id)}) { characters { name images { url type } } } }`);
  const characters = data?.videogame?.characters ?? [];
  const index = readJSON(indexFile, {});
  mkdirSync(icons, { recursive: true });
  for (const { name, images } of characters) {
    const file = `${id}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '')}.png`;
    if (!existsSync(path.join(icons, file))) {
      const { bytes, status } = await fetchIcon(images);
      if (!bytes) {
        console.log(`no icon for ${name}${status ? `: ${status}` : ''}`);
        continue;
      }
      writeFileSync(path.join(icons, file), bytes);
    }
    index[`${game}|${name}`] = file;
  }
  writeJSON(indexFile, index, '\n');
  console.log(`${game} roster (${characters.length}): ${JSON.stringify(characters.map((each) => each.name))}`);
}

export async function backfillGames(root = ROOT, args = []) {
  for (const { dir, extraGames = [] } of everySeries(root)) for (const game of extraGames) {
    if (args.includes('--icons')) await fetchIcons(root, game);
    const onEvent = ({ name, played }) => {
      if (!played) console.log(`no sets played: ${name}`);
    };
    const { checked, brackets } = await scrapeExtraGame(dir, game, { onEvent });
    console.log(`${game.name}: ${checked} checked, ${brackets} saved`);
  }
}

export function run(args, root = ROOT) {
  setRequestGap(900);
  return backfillGames(root, args);
}

asScript(import.meta.url, run);
