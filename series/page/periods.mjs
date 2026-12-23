// how a page splits its nights into years: by calendar year, or by school year for a series at a university
import { monthOf, yearOf } from '../stats/dates.mjs';

const at = (...date) => Date.UTC(...date) / 1000;

export const CALENDAR = {
  name: 'calendar',
  of: yearOf,
  label: String,
  span: (year) => [at(year, 0, 1), at(year, 11, 31)],
};

// a school year goes by the year it starts in, on august 1. june and july count toward the one just ended
export const ACADEMIC = {
  name: 'academic',
  of: (startAt) => (monthOf(startAt) >= 7 ? yearOf(startAt) : yearOf(startAt) - 1),
  label: (year) => `${year}–${String(year + 1).slice(2)}`,
  span: (year) => [at(year, 7, 1), at(year + 1, 5, 1)],
};

// the first day of every quarter between two times
export function quarterStarts(from, to) {
  const yearAt = (time) => new Date(time * 1000).getUTCFullYear();
  const years = Array.from({ length: yearAt(to) - yearAt(from) + 1 }, (_, i) => yearAt(from) + i);
  return years
    .flatMap((year) => [0, 3, 6, 9].map((month) => ({ year, month, startAt: at(year, month, 1) })))
    .filter(({ startAt }) => startAt >= from && startAt <= to);
}
