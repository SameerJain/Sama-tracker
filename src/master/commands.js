import { activePause, messageSettings } from '../message-settings.js';
import { turnedOff } from '../commands/access.js';
import { handleAutocomplete } from '../commands/autocomplete.js';
import { handleButton } from '../commands/buttons.js';
import { commandList } from '../commands/definitions.js';
import { webOnlyCommand } from '../commands/groups.js';
import { handleCommand } from '../commands/index.js';
import { failureMessage } from '../commands/replies.js';
import { inTurn } from '../commands/turns.js';
import { standIn } from './stand-in.js';

// a command, a reply's button or a box's suggestions, run from the page by the same handlers and turns discord's go through

export const COMMANDS = commandList();
export const isOff = (name) => Boolean(turnedOff({}, name));

const findCommand = (name) => COMMANDS.find((command) => command.name === name);

async function answer(request, handler, guildId, guild) {
  let interaction;
  try {
    interaction = await standIn(request, guildId, guild);
  } catch (err) {
    return { error: err.message };
  }
  // shortcut: the page waits on one request, so a report slower than the host's request timeout still runs but its
  // reply never reaches the page. stream the replies to the page if long verbose reports from here become common
  try {
    await inTurn(interaction, () => handler(interaction));
  } catch (err) {
    console.error(`master view ${request.command?.name ?? 'button'} failed:`, err);
    interaction.messages.push({ content: failureMessage(err) });
  }
  return { ok: true, messages: interaction.messages };
}

// why a command can't post in discord right now, or nothing when it can
function cantPost({ name }) {
  if (isOff(name)) {
    return messageSettings().webOnly && webOnlyCommand(name)
      ? `/${name} only changes on this page while Website-only controls is on. Turn that off under Features to run it in Discord.`
      : `/${name} is turned off in this server. Turn it on under Features to run it in Discord.`;
  }
  if (activePause()?.what === 'all') return 'This server is paused, so nothing posts there. Resume it first.';
}

export function runCommand({ name, values, discord = true }, guildId, guild) {
  const command = findCommand(name);
  if (!command) return { error: 'unknown command' };
  const refused = discord && cantPost(command);
  if (refused) return { error: refused };
  return answer({ command, values, discord }, handleCommand, guildId, guild);
}

export function pressButton({ customId }, guildId, guild) {
  if (typeof customId !== 'string' || !customId) return { error: 'pick a button' };
  return answer({ customId: customId.slice(0, 100) }, handleButton, guildId, guild);
}

// what discord would list under the box while it's being typed in
export async function suggestOptions({ name, option, value }, guildId, guild) {
  const command = findCommand(name);
  if (!command) return { error: 'unknown command' };
  const focused = { name: String(option ?? ''), value: String(value ?? '').slice(0, 100) };
  const interaction = await standIn({ command, focused, discord: false }, guildId, guild);
  await handleAutocomplete(interaction);
  return { ok: true, choices: interaction.choices ?? [] };
}
