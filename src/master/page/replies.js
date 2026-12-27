import { act } from './api.js';
import { load } from './load.js';
import { markdown } from './markdown.js';
import { markup } from './markup.js';
import { failed, say, tell } from './page.js';
import { actions, button, link, webAddress } from './parts.js';

const ATTACHMENT = 'attachment://';
const BUFFALO_BLUE = 0x00338d;

// uploaded pictures come along with the reply, under the name its card uses
function picture(reply, image, kind) {
  const source = image?.url?.startsWith(ATTACHMENT) ? reply.files?.[image.url.slice(ATTACHMENT.length)] : image?.url;
  return source && markup`<img class="${kind}" src="${source}" alt="">`;
}

// only ever a color, whatever the card says
const cardColor = ({ color }) => `#${((Number(color) || BUFFALO_BLUE) & 0xffffff).toString(16).padStart(6, '0')}`;

export const card = (page, reply, embed) => markup`
  <div class="card" data-color="${cardColor(embed)}">
    ${picture(reply, embed.thumbnail, 'thumb')}
    ${embed.author?.name && markup`<div class="mute">${embed.author.name}</div>`}
    ${embed.title && markup`<b>${link(embed.url, markdown(page, embed.title))}</b>`}
    ${embed.description && markup`<div>${markdown(page, embed.description)}</div>`}
    ${embed.fields?.map(
      ({ name, value }) => markup`
      <div class="field"><b>${markdown(page, name)}</b><br>${markdown(page, value)}</div>`,
    )}
    ${picture(reply, embed.image, 'big')}
    ${embed.footer?.text && markup`<small class="tiny">${embed.footer.text}</small>`}
  </div>`;

const replyButton = ({ url, label, customId, disabled }) =>
  url
    ? markup`<a class="button" href="${webAddress(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    : button(label, { 'data-press': customId, disabled: Boolean(disabled) });

// where an answer went: posted for everyone, or private the way discord would only show it to whoever ran it
function whereItWent(reply) {
  if (reply.posted) return markup`<small class="posted">Posted in #${reply.posted}</small>`;
  return reply.private && markup`<small class="where">Only you would see this in Discord</small>`;
}

const answer = (page, title, reply) => markup`
  <div class="who"><b>${title}</b>${whereItWent(reply)}</div>
  ${reply.content && markup`<div>${markdown(page, reply.content)}</div>`}
  ${reply.embeds?.map((embed) => card(page, reply, embed))}
  ${reply.buttons?.length > 0 && actions(...reply.buttons.map(replyButton))}`;

// the page's policy turns down a style written in html, so a card's color goes on from here
export function paint(root) {
  for (const each of root.querySelectorAll('[data-color]')) each.style.borderColor = each.dataset.color;
}

// adds a command's answer above the ones already there
function show(page, title, messages) {
  const replies = messages.length ? messages : [{ content: 'Done.' }];
  const html = replies.map((reply) => markup`<div class="reply">${answer(page, title, reply)}</div>`);
  page.out.insertAdjacentHTML('afterbegin', markup`${html}`);
  paint(page.out);
  page.out.scrollIntoView({ block: 'nearest' });
}

// runs a command and hands back its messages, or nothing when it failed. quiet leaves its answer to the top line.
// nothing posts in discord unless Run in Discord was pressed
export async function run(page, name, values, { quiet = false, discord = false } = {}) {
  const update = quiet ? say : tell;
  const { route } = page;
  update(page, `Running /${name}...`);
  try {
    const { messages } = await act(page, 'command', { name, values, discord });
    // its answer belongs to a page they left
    if (!quiet && page.route === route) {
      page.out.innerHTML = '';
      show(page, `/${name}`, messages);
    }
    const posted = messages.find((reply) => reply.posted)?.posted;
    say(page, posted ? `Posted /${name} in #${posted}.` : `Ran /${name}.`);
    await load(page);
    return messages;
  } catch (err) {
    if (quiet) say(page, err.message, true);
    else failed(page, err);
  }
}

// presses a button on a reply
export async function press(page, pressed) {
  say(page, 'Pressing the button...');
  try {
    const { messages } = await act(page, 'button', { customId: pressed.dataset.press });
    // more and Are you sure change their own message, anything else answers with a new one
    const swapped = messages.find((reply) => reply.replaces);
    if (swapped?.content || swapped?.embeds?.length) {
      const home = pressed.closest('.reply');
      home.innerHTML = answer(page, home.querySelector('b')?.textContent, swapped);
      paint(home);
    }
    const rest = messages.filter((reply) => !reply.replaces);
    if (rest.length) show(page, 'Button', rest);
    say(page, 'Done.');
  } catch (err) {
    show(page, 'Button', [{ content: err.message }]);
    return say(page, err.message, true);
  }
  await load(page);
}
