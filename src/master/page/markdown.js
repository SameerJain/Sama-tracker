import { alreadyEscaped, escapeHtml } from './markup.js';
import { channelTag, personName, roleTag } from './page.js';

function timestamp(at, style = '') {
  const time = new Date(at * 1000);
  return /d/i.test(style) ? time.toLocaleDateString() : time.toLocaleString();
}

// discord's markdown, mentions and timestamps, enough to read a reply. escaped first, so nothing in it is markup
export function markdown(page, text) {
  const html = escapeHtml(text)
    // an escaped character is only ever itself, so a name written [like](this) isn't a link here either
    .replace(/\\([\\*_~`|[\]#.-])/g, (_, character) => `&#${character.charCodeAt()};`)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/&lt;t:(\d+)(?::(\w))?&gt;/g, (_, at, style) => timestamp(at, style))
    .replace(/&lt;#(\d+)&gt;/g, (_, id) => escapeHtml(channelTag(page, id)))
    .replace(/&lt;@&amp;(\d+)&gt;/g, (_, id) => escapeHtml(roleTag(page, id)))
    .replace(/&lt;@!?(\d+)&gt;/g, (_, id) => `@${escapeHtml(personName(page, id))}`)
    .replace(/^### (.*)$/gm, '<b>$1</b>')
    .replace(/^-# (.*)$/gm, '<small class="tiny">$1</small>');
  return alreadyEscaped(html);
}
