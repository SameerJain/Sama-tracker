// a slash command, button press or menu pick the way discord.js hands it over
import { MessageFlags } from 'discord.js';

const isPrivate = (options) => options?.flags === MessageFlags.Ephemeral;

// values are the options someone filled in, by name. calls keeps everything the bot did with it, in order, like
// ['reply', payload] or ['edit', payload]. anything else in the settings goes on the interaction as it is, over what's here
export function fakeInteraction(command, { values = {}, user = 'crew-discord', manager = true, ...rest } = {}) {
  const [commandName, ...path] = command.split(' ');
  const value = (name) => values[name] ?? null;
  const calls = [];
  const call = (what) => async (payload) => { calls.push(payload === undefined ? [what] : [what, payload]); };
  const run = {
    calls,
    commandName,
    user: typeof user === 'string' ? { id: user, username: user, displayName: user } : user,
    memberPermissions: { has: () => manager },
    createdTimestamp: Date.now(),
    deferred: false,
    replied: false,
    ephemeral: false,
    options: {
      getSubcommandGroup: () => (path.length > 1 ? path[0] : null),
      getSubcommand: () => path.at(-1) ?? null,
      getString: value,
      getBoolean: value,
      getInteger: value,
      getNumber: value,
      getChannel: value,
      getRole: value,
      getAttachment: value,
      getUser: value,
      getMember: () => values.member ?? null,
    },
    reply: async (payload) => {
      calls.push(['reply', payload]);
      run.replied = true;
      run.ephemeral = isPrivate(payload);
    },
    deferReply: async (options) => {
      calls.push(options ? ['defer', options] : ['defer']);
      run.deferred = true;
      run.ephemeral = isPrivate(options);
    },
    deferUpdate: async () => {
      calls.push(['update']);
      run.deferred = true;
    },
    editReply: call('edit'),
    followUp: call('followUp'),
    deleteReply: call('delete'),
    ...rest,
  };
  return run;
}

// everything the bot said, in order
export const replies = ({ calls }) => calls.filter(([what]) => ['reply', 'edit', 'followUp'].includes(what)).map(([, payload]) => payload);

// the same as one message, since a long answer carries on in follow-ups
export function answer(run) {
  const said = replies(run);
  return said.length > 1 ? { ...said[0], content: said.map((payload) => payload.content).join('\n') } : said[0];
}
