import { markup } from '../markup.js';
import { channelTag, personName, roleTag } from '../page.js';
import { actions, dropdown, facts, link, mute, openButton, runButton, section, table } from '../parts.js';

// each /notification-settings list, the way its options describe it
const PINGS = {
  calls: 'Their match gets called',
  next: 'Their next opponent is decided',
  streams: 'Their set goes on stream',
  registration: 'Registration reminders',
  dm_registration: 'A DM 1 hour before registration closes',
  dm_start: 'A DM 1 hour before the tournament starts',
};

export function pings(page) {
  const { snap } = page;
  const offered = Object.entries(snap.pings).filter(([kind]) => snap.notificationOptions.includes(kind));
  const rows = offered.map(([kind, ids]) => [PINGS[kind], ids.map((id) => personName(page, id)).join(', ') || mute('Nobody')]);
  return section(
    'Pings',
    "Who gets pinged for what. People set their own with /notification-settings, and you can change anyone's.",
    markup`
      ${table(['When', 'Who'], rows)}
      ${actions(openButton('notification-settings', "Change someone's pings"))}`,
  );
}

// its own thing, not a feature switch: the role picker and per-TO remove buttons run whatever the groups say
export function organizers(page) {
  const { roles, toRole } = page.snap;
  const choices = roles.map(({ id, name }) => [id, `@${name}`]);
  const rows = toRole.members.map((id) => [personName(page, id), runButton('t-o role remove', 'Remove', { user: id })]);
  return section(
    'TOs',
    "TOs can change the bot's settings and who it tracks. Until there's a TO role, anyone with Manage Server can.",
    markup`
      ${facts([
        'Role',
        markup`
        ${dropdown(
          { 'data-picker': 'to-role', 'aria-label': 'TO role' },
          toRole.id ? choices : [['', 'Not made yet'], ...choices],
          toRole.id,
        )}
        <small>${
          toRole.id ? 'Picking a different role starts the list below over.' : 'Adding the first TO makes one, or pick a role here.'
        }</small>`,
      ])}
      ${table(['TO', ''], rows, 'None yet.')}
      ${actions(openButton('t-o role add', 'Add a TO'), runButton('t-o role list', 'Refresh this list'))}`,
  );
}

export function socialLinks({ snap }) {
  const rows = snap.socials.map(({ name, url }) => [name, link(url, url), runButton('t-o socials remove', 'Remove', { link: url })]);
  return section(
    'Social links',
    'What /socials shows.',
    markup`
    ${table(['Name', 'Link', ''], rows, 'None yet.')}
    ${actions(openButton('t-o socials add', 'Add a link'))}`,
  );
}

export function matchmaking(page) {
  const { matchmaking: roles, matchmakingChannels: channels } = page.snap;
  const row = (game, label) => [
    label,
    roles[game] ? roleTag(page, roles[game]) : mute('Made the first time someone asks for it'),
    channels[game] ? channelTag(page, channels[game]) : mute('Wherever the search is run'),
  ];
  return section(
    'Matchmaking',
    'Roles people give themselves to find games, and where their searches post.',
    markup`
    ${table(['Game', 'Role', 'Searches post in'], [row('ult', 'Ultimate'), row('melee', 'Melee')])}
    ${actions(openButton('matchmaking channel', 'Change where searches post'))}`,
  );
}
