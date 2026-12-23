import { t } from '../i18n/index.js';

// a boolean option, false when left out
export const flag = (interaction, name) => interaction.options.getBoolean(name) ?? false;

export const onOff = (on) => (on ? t('on') : t('off'));

// 'YYYY-MM-DD' to unix seconds at the UTC midnight it starts. null when left out, and an error to answer
// with when it isn't a date. the error names what to type instead
export function parseSince(input) {
  if (!input) return { since: null };
  const text = input.trim();
  const [, year, month, day] = text.match(/^(\d{4})-(\d{2})-(\d{2})$/) ?? [];
  const at = Date.UTC(year, month - 1, day);
  // a day past the month's end rolls into the next month, so it has to come back out as typed
  const real = Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === text;
  return real ? { since: at / 1000 } : { error: t`Couldn't read \`${text}\` as a date. Use YYYY-MM-DD, like 2026-01-01.` };
}
