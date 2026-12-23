import { changeText } from '../changes.js';
import { markdown } from '../markdown.js';
import { markup } from '../markup.js';
import { personName } from '../page.js';
import { actionButton, actions, dateTime, folded, mute, section, table } from '../parts.js';

const RECENT_CHANGES = 10;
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
    `Questions (${asked.length})`,
    'What people asked the Smash helper here. Keeps the last 50, newest first.',
    folded('Show questions', table(['When', 'Who', 'Kind', 'Question', 'Answer'], rows, 'Nobody has asked anything yet.')),
  );
}

export function feedback(page) {
  const { snap } = page;
  const statuses = Object.entries(snap.feedbackStatuses);
  const row = ({ id, at, name, by, type, message, status }) => [
    dateTime(at),
    name ?? personName(page, by),
    snap.feedbackTypes[type],
    message,
    markup`
      ${snap.feedbackStatuses[status]}
      ${actions(
        ...statuses
          .filter(([other]) => other !== status)
          .map(([other, label]) => actionButton('feedback-status', label, { id, status: other })),
      )}`,
  ];
  const list = (entries) => table(['When', 'Who', 'About', 'Message', 'Status'], entries.map(row), 'Nothing yet.');
  const all = newestFirst(snap.feedback);
  const resolved = all.filter(({ status }) => status === 'resolved');
  const unresolved = all.filter(({ status }) => status !== 'resolved');
  return section(
    `Feedback (${unresolved.length})`,
    markup`What people sent with <code>/feedback</code> here. Keeps the last 200.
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

function undoCell({ id, undone, canUndo }) {
  if (undone) return mute('Undone');
  return canUndo && actionButton('undo-activity', 'Undo', { id });
}

export function activity(page) {
  const changes = newestFirst(page.snap.activity);
  const row = (entry) => [
    dateTime(entry.at),
    entry.name || 'You, on this page',
    entry.what,
    changesCell(page, entry.changes),
    undoCell(entry),
  ];
  const list = (entries) => table(['When', 'Who', 'With', 'What changed', ''], entries.map(row), 'Nothing has changed yet.');
  const older = changes.slice(RECENT_CHANGES);
  return section(
    'Activity',
    markup`Who changed this server's settings, roles and tracking, newest first. Keeps the last 200.
      Settings can be undone from here until someone changes them again.`,
    markup`
      ${list(changes.slice(0, RECENT_CHANGES))}
      ${older.length > 0 && folded(`Older (${older.length})`, list(older))}`,
  );
}
