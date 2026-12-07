import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// discord rejects the whole registration when one command breaks a limit,
// and nothing else checks definitions.js, so this fails before discord does
const directory = mkdtempSync(join(tmpdir(), 'sama-definitions-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { commands } = await import('../src/commands/definitions.js');
const { commandsFor } = await import('../src/i18n.js');
after(() => rmSync(directory, { recursive: true, force: true }));

function walkOptions(options, visit) {
  for (const option of options ?? []) {
    visit(option);
    walkOptions(option.options, visit);
  }
}

function checkLimits(list, label) {
  const slash = list.filter((command) => command.type === undefined);
  // 100 total, user commands are separate
  assert.ok(slash.length <= 100, `${label}: too many commands: ${slash.length}`);
  assert.ok(slash.length > 30, `${label}: expected most commands, got ${slash.length}`);

  for (const command of slash) {
    assert.match(command.name, /^[a-z0-9_-]{1,32}$/, `${label}: bad command name: ${command.name}`);
    assert.ok(command.description.length <= 100, `${label}: long description: ${command.name}`);
    assert.ok((command.options?.length ?? 0) <= 25, `${label}: too many options: ${command.name}`);

    // required options come before optional ones, discord rejects the reverse. per level
    function checkLevel(options, where) {
      let seenOptional = false;
      for (const option of options ?? []) {
        if (option.required) assert.equal(seenOptional, false, `${label}: required after optional: ${where} ${option.name}`);
        else if (option.type !== 1 && option.type !== 2) seenOptional = true;
        checkLevel(option.options, `${where} ${option.name}`);
      }
    }
    checkLevel(command.options, command.name);

    walkOptions(command.options, (option) => {
      assert.match(option.name, /^[a-z0-9_-]{1,32}$/, `${label}: bad option name: ${command.name} ${option.name}`);
      assert.ok((option.description?.length ?? 0) <= 100, `${label}: long option description: ${command.name} ${option.name}`);
      // discord enforces 25 options at EVERY level (subcommands and subcommand groups too), not only top-level
      assert.ok((option.options?.length ?? 0) <= 25, `${label}: too many options: ${command.name} ${option.name} has ${option.options?.length}`);
      assert.ok((option.choices?.length ?? 0) <= 25, `${label}: too many choices: ${command.name} ${option.name}`);
      for (const choice of option.choices ?? []) {
        assert.ok(choice.name.length <= 100, `${label}: long choice name: ${command.name} ${option.name} ${choice.name}`);
      }
    });

    // names, descriptions and choices under 8000 chars combined per command, discord's limit.
    // discord counts the longest localization per string
    const longest = (base, locs) => Math.max(base.length, ...Object.values(locs ?? {}).map((text) => text.length));
    let chars = longest(command.name, command.name_localizations) + longest(command.description, command.description_localizations);
    walkOptions(command.options, (option) => {
      chars += longest(option.name, option.name_localizations) + longest(option.description ?? '', option.description_localizations);
      for (const choice of option.choices ?? []) {
        chars += longest(choice.name, choice.name_localizations) + String(choice.value).length;
      }
    });
    assert.ok(chars <= 8000, `${label}: too much text: ${command.name} has ${chars} chars`);
  }
}

test('slash commands fit discord limits in English and Spanish', async () => {
  checkLimits(commands, 'en');
  checkLimits(commandsFor(commands, 'es'), 'es');
});

test('user commands fit discord limits', async () => {
  const { ApplicationCommandType } = await import('discord.js');
  const user = commands.filter((command) => command.type === ApplicationCommandType.User);
  assert.ok(user.length <= 5, `too many user commands: ${user.length}`);
  for (const command of user) {
    // the name is what the menu shows, so capitals and spaces are fine
    assert.ok(command.name.length <= 100, `long user command name: ${command.name}`);
    assert.equal(command.description, undefined, `user commands take no description: ${command.name}`);
  }
});
