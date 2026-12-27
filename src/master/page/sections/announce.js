import { act } from '../api.js';
import { markup } from '../markup.js';
import { tell } from '../page.js';
import { actions, button, dateTime, plural, section, table } from '../parts.js';
import { card, paint } from '../replies.js';

// the owner's message to every server

export const writeMessage = ({ snap }) =>
  section(
    'Message every server',
    "Goes in each server's bot updates channel, or its main one, even with bot updates off. It pings nobody. For things like start.gg being down or a feature being off.",
    markup`
      <label class="field"><span>Message</span>
        <textarea data-field="text" rows="6" maxlength="${snap.messageLength}"></textarea>
      </label>
      ${actions(button('Preview', { 'data-announce': '' }))}`,
  );

export function sentMessages({ snap }) {
  const reached = ({ got, servers, goingOut }) => [
    `${got} of ${plural(servers, 'server')}`,
    goingOut ? markup`<small>Still sending</small>` : got < servers && markup`<small class="err">Discord didn't take the rest</small>`,
  ];
  const row = (each) => [
    markup`${dateTime(each.at)}<small>By ${each.by}</small>`,
    markup`<div class="typed">${each.text}</div>`,
    reached(each),
  ];
  return section('Sent before', 'The last 20.', table(['When', 'Message', 'Reached'], snap.announcements.map(row), 'Nothing sent yet.'));
}

// shows the card as servers get it, with the button that really sends it. that button carries what was previewed, so typing
// more afterwards can't go out unseen
export async function previewMessage(page, _, pressed) {
  const { value: text } = pressed.closest('section').querySelector('[data-field="text"]');
  const { route } = page;
  const preview = await act(page, 'preview-announcement', { text });
  if (page.route !== route) return;
  const missing = preview.skipped > 0 && ` ${plural(preview.skipped, 'server')} won't get it: paused, switched off, or no bot channel yet.`;
  tell(page, 'This is how it looks. Nothing is sent yet.');
  page.out.innerHTML = markup`
    <div class="reply">${preview.embeds.map((embed) => card(page, preview, embed))}</div>
    <div class="confirm">
      <p>Send this to ${plural(preview.servers, 'server')}? It can't be taken back.${missing}</p>
      <div class="row">
        ${button('Send it', { 'data-act': 'announce', 'data-text': preview.text, 'data-confirmed': 'yes', class: 'danger' })}
        ${button('Cancel', { 'data-act': 'cancel' })}
      </div>
    </div>`;
  page.asking = pressed;
  paint(page.out);
  page.out.querySelector('[data-act="cancel"]').focus();
}
