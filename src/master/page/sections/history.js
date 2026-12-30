import { changeText } from '../changes.js';
import { markdown } from '../markdown.js';
import { markup } from '../markup.js';
import { personName, serverPath } from '../page.js';
import { actionButton, actions, dateTime, folded, mute, section, table } from '../parts.js';

const ON_OVERVIEW = 3;
// a bulk add can be hundreds
const CHANGES_SHOWN = 8;

const newestFirst = (list) => [...list].reverse();

export function questions(page) {
  const asked = newestFirst(page.snap.askHistory);
  const rows = asked.map(({ at, name, by, kind, question, answer }) => [
    at && dateTime(at),
    name || personName(page, by) || 'Someone',
    kind === 'ask-me' ? '/ask-me' : '@mention',
    markdown(page, question),
    markdown(page, answer),
  ]);
  return section(
    'What people asked the Smash helper',
    'The last 50 questions from this server, newest first. They are only for whoever runs the server, so keep them private.',
    table(['When', 'Who', 'Kind', 'Question', 'Answer'], rows, 'Nobody has asked anything yet.'),
  );
}

// /feedback from every server, for the people who run the bot
export function feedback({ snap }) {
  const statuses = Object.entries(snap.feedbackStatuses);
  const row = ({ id, at, name, by, type, command, message, status, server }) => [
    dateTime(at),
    markup`${name ?? by}<small>${server.name}</small>`,
    command ? markup`${snap.feedbackTypes[type]}<small>${command}</small>` : snap.feedbackTypes[type],
    message,
    markup`
      ${snap.feedbackStatuses[status]}
      ${actions(
        ...statuses
          .filter(([other]) => other !== status)
          .map(([other, label]) => actionButton('feedback-status', label, { id, status: other, server: server.id })),
      )}`,
  ];
  const list = (entries) => table(['When', 'Who', 'About', 'Message', 'Status'], entries.map(row), 'Nothing yet.');
  const resolved = snap.feedback.filter(({ status }) => status === 'resolved');
  const unresolved = snap.feedback.filter(({ status }) => status !== 'resolved');
  return section(
    `Not resolved yet (${unresolved.length})`,
    markup`What people sent with <code>/feedback</code>, newest first. Each server keeps its last 200.
      Nobody gets told when you change a status.`,
    markup`
      ${list(unresolved)}
      ${resolved.length > 0 && folded(`Resolved (${resolved.length})`, list(resolved))}`,
  );
}

function changesCell(page, changes) {
  const lines = changes.slice(0, CHANGES_SHOWN).map((change) => changeText(page, change));
  if (changes.length > CHANGES_SHOWN) lines.push(mute(`and ${changes.length - CHANGES_SHOWN} more`));
  return lines.map((line, i) => markup`${i > 0 && markup`<br>`}${line}`);
}

function undoCell({ id, what, undone, canUndo }) {
  if (undone) return mute('Undone');
  return canUndo && actionButton('undo-activity', 'Undo', { id, about: what });
}

function changeTable(page, entries) {
  const row = (entry) => [
    dateTime(entry.at),
    entry.name || "The bot's owner",
    entry.what,
    changesCell(page, entry.changes),
    undoCell(entry),
  ];
  return table(['When', 'Who', 'With', 'What changed', ''], entries.map(row), 'Nothing has changed yet.');
}

export const activity = (page) =>
  section(
    'What changed here',
    'Who changed the settings, roles and tracking, newest first. Keeps the last 200. Settings can be undone from here until someone changes them again.',
    changeTable(page, newestFirst(page.snap.activity)),
  );

export function latestChanges(page) {
  const { activity: changes } = page.snap;
  return (
    changes?.length > 0 &&
    section(
      'Latest changes',
      markup`<a href="${serverPath(page, 'activity')}">All of them</a>`,
      changeTable(page, newestFirst(changes).slice(0, ON_OVERVIEW)),
    )
  );
}
