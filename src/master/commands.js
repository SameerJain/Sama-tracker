import { ApplicationCommandOptionType } from 'discord.js';
import { AI_GROUPS, activePause, aiAllowed, commandsOn, messageSettings, offEverywhere, wrappedClosed } from '../message-settings.js';
import { turnedOff } from '../commands/access.js';
import { handleAutocomplete } from '../commands/autocomplete.js';
import { handleButton } from '../commands/buttons.js';
import { choiceCommand } from '../commands/confirm.js';
import { commandList } from '../commands/definitions.js';
import { groupOf, webOnlyCommand } from '../commands/groups.js';
import { handleCommand } from '../commands/index.js';
import { failureMessage } from '../commands/replies.js';
import { inTurn } from '../commands/turns.js';
import { SUPPORT } from './guard.js';
import { atLeast } from './levels.js';
import { searchMembers } from './options.js';
import { standIn } from './stand-in.js';

// a command, a reply's button or a box's suggestions, run from the page by the same handlers and turns discord's go through

export const COMMANDS = commandList();
export const isOff = (name) => Boolean(turnedOff({}, name));

const findCommand = (name) => COMMANDS.find((command) => command.name === name);

// the buttons each login got shown in each server, the last 200. a button's id says what it does and for who, so one
// that only the browser made up can't be pressed
const BUTTONS_KEPT = 200;
const LOGINS_KEPT = 500;
const shownButtons = new Map();
const buttonsKey = ({ viewer }, guildId) => `${viewer.sessionId} ${guildId}`;

function noteButtons(messages, by, guildId) {
  const ids = messages.flatMap(({ buttons = [] }) => buttons.map(({ customId }) => customId)).filter(Boolean);
  if (!ids.length) return;
  const key = buttonsKey(by, guildId);
  const kept = [...shownButtons.get(key) ?? [], ...ids].slice(-BUTTONS_KEPT);
  shownButtons.delete(key);
  shownButtons.set(key, kept);
  if (shownButtons.size > LOGINS_KEPT) shownButtons.delete(shownButtons.keys().next().value);
}

async function answer(request, handler, guildId, guild, by) {
  let interaction;
  try {
    interaction = await standIn(request, guildId, guild, by);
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
  noteButtons(interaction.messages, by, guildId);
  return { ok: true, messages: interaction.messages };
}

// one the bot's owner switched off in every server. only its own staff can still try it, and only on the page
const offForAll = ({ name }) => offEverywhere('commands', groupOf(name)) && `/${name} is switched off everywhere for now, by the bot's owner.`;

// why a command can't post in discord right now, or nothing when it can
function cantPost({ name }) {
  if (offForAll({ name })) return offForAll({ name });
  if (isOff(name)) {
    return messageSettings().webOnly && webOnlyCommand(name)
      ? `/${name} only changes on this page while Website-only controls is on. Turn that off under Features to run it in Discord.`
      : `/${name} is turned off in this server. Turn it on under Features to run it in Discord.`;
  }
  if (activePause()?.what === 'all') return 'This server is paused, so nothing posts there. Resume it first.';
}

// with the setup commands off, only someone with Manage Server changes a server's setup. what to tell everyone else
export const setupLocked = (level) => !commandsOn('setup') && !atLeast(level, 'manager')
  && 'Only someone with Manage Server can change this server\'s setup right now.';

// these only exist to ping people. run anywhere else they'd use up their cooldown with nobody pinged
export const DISCORD_ONLY = ['registration-warn', 'matchmaking search'];

// the switches are for discord, but these hold on the website too, or nothing when it can run
function cantRun({ name }, { level }, discord) {
  const group = groupOf(name);
  if (offForAll({ name }) && !atLeast(level, 'admin')) return offForAll({ name });
  if (!discord && DISCORD_ONLY.includes(name)) return `/${name} pings people, so it only runs in Discord.`;
  if (AI_GROUPS.includes(group) && !aiAllowed() && !atLeast(level, 'owner')) return `/${name} isn't open to this server yet. Ask in the support server: ${SUPPORT}`;
  if (group === 'wrapped') return wrappedClosed();
  if (group === 'setup') return setupLocked(level);
}

export function runCommand({ name, values, discord = true }, guildId, guild, by) {
  const command = findCommand(name);
  if (!command) return { error: 'unknown command' };
  const refused = cantRun(command, by, discord) || (discord && cantPost(command));
  if (refused) return { error: refused };
  return answer({ command, values, discord }, handleCommand, guildId, guild, by);
}

export function pressButton({ customId }, guildId, guild, by) {
  if (!shownButtons.get(buttonsKey(by, guildId))?.includes(customId)) return { error: 'That button is too old. Run the command again.' };
  // a question asked before the setup commands were switched off can't be answered after
  const name = choiceCommand(customId);
  const refused = name && cantRun({ name }, by, true);
  if (refused) return { error: refused };
  return answer({ customId }, handleButton, guildId, guild, by);
}

// what discord would list under the box while it's being typed in
export async function suggestOptions({ name, option, value }, guildId, guild, by) {
  const command = findCommand(name);
  if (!command) return { error: 'unknown command' };
  const typed = String(value ?? '').slice(0, 100);
  // discord has a picker of its own for a person
  if (command.options.find((each) => each.name === option)?.type === ApplicationCommandOptionType.User) {
    const members = await searchMembers(guild, typed.trim());
    return { ok: true, choices: members.map(({ id, displayName }) => ({ name: displayName, value: id })) };
  }
  const focused = { name: String(option ?? ''), value: typed };
  const interaction = await standIn({ command, focused, discord: false }, guildId, guild, by);
  await handleAutocomplete(interaction);
  return { ok: true, choices: interaction.choices ?? [] };
}
