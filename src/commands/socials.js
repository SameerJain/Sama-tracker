import { MessageFlags } from 'discord.js';
import { state, save } from '../store.js';
import { linkSafe } from '../embeds/shared.js';
import { t } from '../i18n/index.js';
import { TRACK_LIMITS, trackedCount, trackingRoom } from '../message-settings.js';
import { confirmable, undoRow } from './confirm.js';
import { NO_PINGS, replyEphemeral } from './replies.js';
import { isTO, notTO } from './to.js';
import { escapeMarkdown } from '../format.js';

// remove autocompletes with the link as the value, which discord caps at 100
const SOCIAL_URL_LENGTH = 100;

// twitch.tv/name works without the https. null for anything that isn't a web link
function socialUrl(input) {
  const text = input.trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  // "hello" parses as https://hello/, and twitch.tv@evil.example goes to evil.example
  if (!url.hostname.includes('.') || url.username || url.password) return null;
  return linkSafe(url.href);
}

// /t-o socials, TOs only. ephemeral so edits don't clutter the channel and a name can't ping anyone
function socialsAdd(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('edit the socials'));
  const reply = (content) => replyEphemeral(interaction, content);
  const typed = interaction.options.getString('name', true).trim();
  const url = socialUrl(interaction.options.getString('link', true));
  if (!url) return reply(t('That isn\'t a web link. Paste the profile, channel or page link.'));
  if (url.length > SOCIAL_URL_LENGTH) return reply(t`Links can be up to ${SOCIAL_URL_LENGTH} characters.`);

  const listed = state.socials.find((social) => social.url === url);
  if (listed) return reply(t`That link is already in \`/socials\` under ${escapeMarkdown(listed.name)}.`);

  if (!trackingRoom('socials')) return reply(tooMany());

  // "716 esports" goes on the same line as "716 Esports", spelled like the first one
  const name = state.socials.find((social) => social.name.toLowerCase() === typed.toLowerCase())?.name ?? typed;
  state.socials.push({ name, url });
  save();
  return reply(t`Added ${url} under ${escapeMarkdown(name)}.`);
}

function socialsRemove(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('edit the socials'));
  // autocomplete sends the saved link, typing it out might leave off the https
  const url = socialUrl(interaction.options.getString('link', true));
  const social = state.socials.find((each) => each.url === url);
  if (!social) return replyEphemeral(interaction, t('That link isn\'t in `/socials`. Pick one from the list.'));

  const kept = { social, at: state.socials.indexOf(social), before: trackedCount('socials') };
  state.socials = state.socials.filter((each) => each !== social);
  save();
  // the link can be too long for a button id, so the button goes by this command instead
  return interaction.reply({
    content: t`Removed ${social.url} from ${escapeMarkdown(social.name)}.`,
    components: undoRow(interaction, 'social', String(interaction.id), kept),
    flags: MessageFlags.Ephemeral,
    ...NO_PINGS,
  });
}

const tooMany = () => t`\`/socials\` can have ${TRACK_LIMITS.socials} links. Remove one first.`;

// for the link box on remove
function socialChoices(typed) {
  return state.socials.map(({ name, url }) => ({ name: `${name} · ${url.replace(/^https?:\/\//, '')}`, value: url }))
    .filter(({ name }) => name.toLowerCase().includes(typed.toLowerCase()))
    .slice(0, 25)
    .map(({ name, value }) => ({ name: name.slice(0, 100), value }));
}

// back where it was in the list, so /socials reads the same as before
confirmable('social', {
  command: '/t-o socials remove',
  authorize: isTO,
  undo: ({ social, at, before }) => {
    if (state.socials.some((each) => each.url === social.url)) return t('That link is back in `/socials` already.');
    if (!trackingRoom('socials', before)) return tooMany();
    state.socials.splice(at, 0, social);
    save();
    return t`Put ${social.url} back under ${escapeMarkdown(social.name)}.`;
  },
  tooLate: () => t('Too late to undo. `/t-o socials add` it again.'),
});

export { socialsAdd, socialsRemove, socialChoices };
