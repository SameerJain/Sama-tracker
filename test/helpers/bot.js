// a bot test imports this before anything from src/. src/store.js picks its folder and the fun posts call Claude as they
// load, so by then the folder has to be a temp one and every real key has to be gone
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';

const SETTINGS = [
  'ALERT_WEBHOOK', 'ANTHROPIC_API_KEY', 'CHANNEL_ID', 'CONTACT_EMAIL', 'DISCORD_CLIENT_SECRET', 'DISCORD_TOKEN', 'GUILD_ID', 'MASTER_KEY', 'MULTI_GUILD', 'RAILWAY_DEPLOYMENT_ID',
  'RAILWAY_ENVIRONMENT_NAME', 'RAILWAY_GIT_COMMIT_MESSAGE', 'RAILWAY_PROJECT_ID', 'RAILWAY_PUBLIC_DOMAIN', 'RAILWAY_TOKEN', 'SITE_URL', 'STARTGG_TOKEN',
  'YOUTUBE_API_KEY',
];

export const stateDir = mkdtempSync(join(tmpdir(), 'sama-'));
process.env.STATE_DIR = stateDir;
for (const name of SETTINGS) delete process.env[name];

after(() => {
  // a check still in line when the tests end used to go out to the real start.gg. now it waits forever, which also lets
  // the process end
  globalThis.fetch = () => new Promise(() => {});
  rmSync(stateDir, { recursive: true, force: true });
});
