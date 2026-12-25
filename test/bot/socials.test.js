import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PermissionFlagsBits } from 'discord.js';
import { fakeInteraction, replies } from '../helpers/interaction.js';
import { stateDir } from '../helpers/bot.js';
import { state, flushSave } from '../../src/store.js';
import { commands } from '../../src/commands/definitions.js';
import { handleAutocomplete } from '../../src/commands/autocomplete.js';
import { handleCommand } from '../../src/commands/index.js';

async function run(command, values) {
  const interaction = fakeInteraction(command, { values });
  await handleCommand(interaction);
  return replies(interaction)[0];
}

const add = (name, link) => run('t-o socials add', { name, link });
const remove = (link) => run('t-o socials remove', { link });
const shown = async () => (await run('socials')).embeds[0].data.description;

test('socials runs on its own and editing is under /t-o, hidden from everyone without Manage Server', () => {
  assert.equal(commands.find(c => c.name === 'socials')?.options, undefined);
  const to = commands.find(c => c.name === 't-o');
  assert.equal(to.default_member_permissions, PermissionFlagsBits.ManageGuild.toString());
  assert.deepEqual(to.options.find(o => o.name === 'socials').options.map(o => o.name), ['add', 'remove']);
  assert.equal(commands.some(c => c.name === 'socials_edit'), false);
});

test('an empty list says how to add a link', async () => {
  state.socials = [];
  assert.match(await shown(), /\/t-o socials add/);
});

test('links save without https and share a line under the first spelling of a name', async () => {
  state.socials = [];
  await add('716 Esports', 'x.com/716esports');
  await add('716 esports', 'https://www.twitch.tv/716esports');
  await add('abbrchive', 'https://www.youtube.com/@abbrchive/featured');

  flushSave();
  const saved = JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8')).socials;
  assert.deepEqual(saved, [
    { name: '716 Esports', url: 'https://x.com/716esports' },
    { name: '716 Esports', url: 'https://www.twitch.tv/716esports' },
    { name: 'abbrchive', url: 'https://www.youtube.com/@abbrchive/featured' },
  ]);
  assert.equal(await shown(), [
    '**716 Esports** · [X](https://x.com/716esports) · [Twitch](https://www.twitch.tv/716esports)',
    '**abbrchive** · [YouTube](https://www.youtube.com/@abbrchive/featured)',
  ].join('\n'));
});

test('other sites show the whole link and names cannot add formatting', async () => {
  state.socials = [];
  await add('Winters_HQ*', 'winters.example/stream');
  await add('Parens', 'example.com/a(b)');
  assert.equal(await shown(), [
    '**Winters\\_HQ\\*** · https://winters.example/stream',
    '**Parens** · https://example.com/a%28b%29',
  ].join('\n'));
});

test('non-links, disguised hosts, duplicates and overlong links are refused without saving', async () => {
  state.socials = [{ name: '716 Esports', url: 'https://x.com/716esports' }];
  for (const link of ['not a link', 'localhost', 'javascript:alert(1)', 'https://twitch.tv@evil.example', 'x.com/716esports', `x.com/${'a'.repeat(100)}`]) {
    const reply = await add('Someone', link);
    assert.ok(reply.flags, link);
    assert.doesNotMatch(reply.content, /^Added/, link);
  }
  assert.equal(state.socials.length, 1);
});

test('only a TO can add and remove links', async () => {
  state.socials = [];
  const link = 'https://example.com/good';
  const as = async (manager, command, values) => {
    const interaction = fakeInteraction(command, { values, manager });
    await handleCommand(interaction);
    return replies(interaction)[0].content;
  };
  assert.equal(await as(false, 't-o socials add', { name: 'Good', link }), 'Only TOs can edit the socials.');
  assert.equal(state.socials.length, 0);
  // no TO role yet, so Manage Server counts as one
  assert.match(await as(true, 't-o socials add', { name: 'Good', link }), /^Added/);
  assert.equal(await as(false, 't-o socials remove', { link }), 'Only TOs can edit the socials.');
  assert.match(await as(true, 't-o socials remove', { link }), /Removed/);
  assert.equal(state.socials.length, 0);
});

test('follow-ups stay private when the reply was', async () => {
  state.socials = Array.from({ length: 120 }, (_, i) => ({ name: `Stream team number ${i} ${'x'.repeat(40)}`, url: `https://twitch.tv/team${i}` }));
  for (const ephemeral of [true, false]) {
    const followUps = [];
    await handleCommand({
      commandName: 'socials', ephemeral, user: { id: 'viewer' },
      options: { getSubcommand: () => null },
      reply: async () => {}, followUp: async r => followUps.push(r),
    });
    assert.ok(followUps.length > 0);
    for (const followUp of followUps) assert.equal(Boolean(followUp.flags), ephemeral);
  }
});

test('remove autocompletes by name or link and accepts a typed link', async () => {
  state.socials = [
    { name: '716 Esports', url: 'https://x.com/716esports' },
    { name: 'Winters HQ', url: 'https://twitch.tv/wintershq' },
  ];
  let choices;
  await handleAutocomplete({
    commandName: 't-o',
    options: { getSubcommandGroup: () => 'socials', getSubcommand: () => 'remove', getFocused: () => 'Winter' },
    respond: async result => { choices = result; },
  });
  assert.deepEqual(choices, [{ name: 'Winters HQ · twitch.tv/wintershq', value: 'https://twitch.tv/wintershq' }]);

  await remove('https://twitch.tv/wintershq');
  await remove('x.com/716esports');
  assert.deepEqual(state.socials, []);
  assert.match((await remove('x.com/716esports')).content, /isn't in/);
});
