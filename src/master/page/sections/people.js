import { markup } from '../markup.js';
import { can, channelTag, personName, roleTag } from '../page.js';
import { actions, commandLink, dropdown, facts, link, mute, runButton, section, table } from '../parts.js';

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
    'Who gets pinged',
    markup`People set their own with <code>/notification-settings</code>, and you can change anyone's.`,
    markup`
      ${table(['When', 'Who'], rows)}
      ${actions(commandLink(page, 'notification-settings', "Change someone's pings"))}`,
  );
}

// the TO role opens this website too, so only someone with Manage Server can pick another one
function rolePicker({ snap: { roles, toRole } }) {
  const choices = roles.map(({ id, name }) => [id, `@${name}`]);
  return markup`
    ${dropdown({ 'data-picker': 'to-role', 'aria-label': 'TO role' }, toRole.id ? choices : [['', 'Not made yet'], ...choices], toRole.id)}
    <small>${toRole.id ? 'Picking a different role starts the list below over.' : 'Adding the first TO makes one, or pick a role here.'}</small>`;
}

// its own thing, not a feature switch: the role picker and per-TO remove buttons run whatever the groups say
export function organizers(page) {
  const { toRole } = page.snap;
  const rows = toRole.members.map((id) => {
    const name = personName(page, id);
    return [name, runButton('t-o role remove', 'Remove', { user: id }, name)];
  });
  const tosCan = page.snap.settings.commandsOff.includes('setup')
    ? 'TOs can change who the bot tracks. Switch on TO setup under Features to let them change its settings too.'
    : "TOs can change the bot's settings and who it tracks.";
  return section(
    'TOs',
    `${tosCan} Anyone with Manage Server can do both on this website. To let TOs see /t-o in Discord, allow their role on it in Server Settings > Integrations.`,
    markup`
      ${facts(['Role', can(page, 'web-only') ? rolePicker(page) : toRole.id ? roleTag(page, toRole.id) : mute('Not made yet')])}
      ${table(['TO', ''], rows, 'None yet.')}
      ${actions(commandLink(page, 't-o role add', 'Add a TO'), runButton('t-o role list', 'Refresh this list'))}`,
  );
}

export function socialLinks(page) {
  const row = ({ name, url }) => [name, link(url, url), runButton('t-o socials remove', 'Remove', { link: url }, name)];
  const rows = page.snap.socials.map(row);
  return section(
    'Social links',
    markup`What <code>/socials</code> shows.`,
    markup`
    ${table(['Name', 'Link', ''], rows, 'None yet.')}
    ${actions(commandLink(page, 't-o socials add', 'Add a link'))}`,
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
    ${actions(commandLink(page, 'matchmaking channel', 'Change where searches post'))}`,
  );
}
