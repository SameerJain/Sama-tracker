import { act, getSnapshot } from './api.js';
import { drawOverview } from './overview.js';
import { say } from './page.js';
import { plural } from './parts.js';
import { commandFor, drawSaveBar, isSaved, note, noteScope, readSwitch, stage } from './switches.js';

const RETRY_MS = 500;

export function flip(page, input) {
  const entry = readSwitch(input);
  // while a save is in flight the snapshot is stale, so a flip back to it still has to send after that save lands
  if (!page.saving && isSaved(page, entry)) page.staged.delete(entry.id);
  else stage(page, entry);
  note(input, page.staged.has(entry.id) ? 'Saving…' : '');
  noteScope(input, entry);
  drawSaveBar(page);
  // one save at a time. flips made while one runs wait for the next pass
  if (page.saving) page.saveAgain = true;
  else saveSwitches(page);
}

// a 502, 503 or 504 from the edge or a dropped connection can mean the save never arrived. setting the same switch again
// is harmless, so it gets one more try before it lands on the Retry button
async function send(page, entry, guildId) {
  const [name, values] = commandFor(page, entry);
  const save = () => act(page, 'command', { name, values, discord: false }, guildId);
  try {
    return await save();
  } catch (err) {
    if (!/error 50[234]\b/.test(err.message) && !(err instanceof TypeError)) throw err;
    await new Promise((resolve) => page.win.setTimeout(resolve, RETRY_MS));
    return save();
  }
}

// sends the staged switches in flip order, until one fails
async function sendStaged(page, guildId) {
  const sent = [];
  for (const entry of [...page.staged.values()]) {
    // flipped again since this pass started, and the newer flip gets its own
    if (page.staged.get(entry.id) !== entry) continue;
    if (!isSaved(page, entry)) {
      try {
        const { messages } = await send(page, entry, guildId);
        sent.push({ entry, messages });
      } catch (failed) {
        return { sent, failed };
      }
    }
    page.staged.delete(entry.id);
  }
  return { sent };
}

async function refreshSnapshot(page, guildId) {
  if (page.snap.current !== guildId) return false;
  const fresh = await getSnapshot(page, guildId).catch(() => null);
  if (!fresh || page.snap.current !== guildId) return false;
  page.snap = fresh;
  return true;
}

// what a switch has to say once its save came back, or nothing when it simply saved
function answerFor(page, { entry, messages: [reply, more] }) {
  if (!isSaved(page, entry)) {
    stage(page, entry);
    return reply?.content || 'The bot turned that back off.';
  }
  if (more && /command picker|lista de comandos/.test(more.content)) return more.content;
  // the background checks skip a server whose bot channel was never picked or got deleted
  const { channels, channelId } = page.snap;
  if (entry.kind === 'settings' && entry.on && !channels.some(({ id }) => id === channelId)) {
    return 'Saved, but nothing posts until you pick a main bot channel under Channels.';
  }
}

export async function saveSwitches(page) {
  if (page.saving || !page.staged.size) return;
  page.saving = true;
  drawSaveBar(page);
  const guildId = page.stagedFor;
  const { sent, failed } = await sendStaged(page, guildId);
  // without a fresh snapshot there's no telling a refusal from a save that landed, and trying a refused one again would
  // flip it back. the saved ones aren't staged anymore either way
  const refreshed = await refreshSnapshot(page, guildId);
  const answers = refreshed ? sent.map((each) => ({ ...each.entry, text: answerFor(page, each) })).filter(({ text }) => text) : [];
  page.saving = false;
  if (!page.open && page.snap.current === guildId) {
    drawOverview(page);
    for (const { selector, text } of answers) note(page.$('view').querySelector(selector), text);
  }
  const problem = failed ? `Couldn't save everything. ${failed.message}` : '';
  drawSaveBar(page, problem);
  const summary = problem || answers[0]?.text || (sent.length && `Saved ${plural(sent.length, 'change')}.`);
  if (summary) say(page, summary, Boolean(problem || answers.length));
  if (!page.saveAgain) return;
  // flips that came in while this ran get their own pass, unless this one broke off
  page.saveAgain = false;
  if (!failed) await saveSwitches(page);
}
