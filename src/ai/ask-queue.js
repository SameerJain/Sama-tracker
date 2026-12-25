import { t } from '../i18n/index.js';

const waiting = [];
let running = 0;

// AI jobs have their own limit; start.gg requests still take turns in its shared queue.
export async function inAskQueue(work, { scope, onStatus = () => {} } = {}) {
  if (scope && waiting.filter((job) => job.scope === scope).length >= 3) {
    return t('You already have several questions queued. Let one finish before sending another.');
  }
  if (waiting.length >= 20) return t('A lot of people are asking right now. Try again in a minute.');
  const notify = async (text) => {
    try { await onStatus(text); }
    catch (err) { console.error('helper progress failed:', err.name); }
  };
  const queued = running >= 3;
  if (queued) {
    const position = waiting.length + 1;
    const ready = new Promise((resolve) => waiting.push({ scope, resolve }));
    await notify(t`Your question is queued. Position: ${position}.`);
    await ready;
  } else running++;
  try {
    if (queued) await notify(t('Sama-tracker is typing...'));
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next.resolve();
    else running--;
  }
}
