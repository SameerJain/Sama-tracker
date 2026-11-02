import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { VIEWER } from '../series/configs.mjs';

const cfg = VIEWER['ub-smash-royale'];
const offViews = [
  { file: 'off-weeks.html', events: 'all', nights: 'off', where: 'both', dataFolder: 'all-off-weeks', everyEvent: true },
  { file: 'offline-off-weeks.html', events: 'all', nights: 'off', where: 'offline', dataFolder: 'offline-off-weeks', everyEvent: true, place: 'offline' },
  { file: 'royale-off-weeks.html', events: 'royale', nights: 'off', dataFolder: 'royale-off-weeks', everyEvent: false },
];

test('UB offers an off-weeks-only view for all events, offline events and Royale', () => {
  assert.equal(cfg.viewAxes.nights.options.off?.label, 'Off weeks only');
  for (const { file, events, nights, where } of offViews) {
    const view = cfg.views.find((each) => each.file === file);
    assert.ok(view, file);
    assert.deepEqual({ events: view.events, nights: view.nights, where: view.where }, { events, nights, where });
    assert.match(view.note, /Every card counts/);
    assert.match(view.note, /winners, characters, matchups and most played H2Hs/);
    assert.match(view.listNote, /off week/);
  }
});

test('every visible option leads to a different valid view while preserving compatible axes', () => {
  const axes = Object.keys(cfg.viewAxes);
  assert.equal(new Set(cfg.views.map((view) => view.file)).size, cfg.views.length);
  for (const view of cfg.views) {
    for (const key of axes.filter((axis) => view[axis] !== undefined)) {
      assert.ok(Object.hasOwn(cfg.viewAxes[key].options, view[key]), `${view.file}: ${key}`);
      const destinations = new Set([view.file]);
      for (const value of Object.keys(cfg.viewAxes[key].options)) {
        if (view[key] === value) continue;
        // use the page's compatibility rule, including hidden axes on online and game-specific views
        const target = cfg.views.find((each) => each[key] === value && axes.every((other) => other === key || each[other] === undefined || view[other] === undefined || each[other] === view[other]));
        assert.ok(target, `${view.file}: ${key}=${value}`);
        assert.ok(!destinations.has(target.file), `${view.file}: ${key}=${value} must change views`);
        destinations.add(target.file);
      }
    }
  }
  for (const where of ['both', 'offline']) {
    for (const nights of ['both', 'on', 'off']) {
      assert.equal(cfg.views.filter((view) => view.events === 'all' && view.where === where && view.nights === nights).length, 1);
    }
  }
  assert.deepEqual(cfg.views.filter((view) => view.where === 'online').map((view) => [view.file, view.nights]), [['online.html', undefined]]);
  assert.deepEqual(cfg.views.filter((view) => view.events === 'royale').map((view) => view.nights).sort(), ['both', 'off', 'on']);
});

test('UB build gives each off-only view its own data and counts off weeks in every card', () => {
  const calls = [];
  const source = readFileSync(new URL('../ub-smash-royale/build.mjs', import.meta.url), 'utf8');
  assert.match(source, /import \{ buildSite \} from '\.\.\/series\/shared\/site\.mjs';/);
  runInNewContext(source.replace(/import \{ buildSite \} from '\.\.\/series\/shared\/site\.mjs';/, ''), {
    buildSite: (slug, options) => calls.push({ slug, ...JSON.parse(JSON.stringify(options)) }),
  });
  assert.deepEqual(calls.map((call) => call.htmlFile ?? 'index.html').sort(), cfg.views.map((view) => view.file).sort());
  assert.equal(new Set(calls.map((call) => call.dataFolder ?? '.')).size, calls.length);
  for (const { file, dataFolder, everyEvent, place } of offViews) {
    const call = calls.find((each) => each.htmlFile === file);
    assert.ok(call, file);
    assert.equal(call.slug, 'ub-smash-royale');
    assert.equal(call.offweeksOnly, true, file);
    assert.equal(call.countOffweeks, true, file);
    assert.equal(call.everyEvent, everyEvent, file);
    assert.equal(call.writeFiles, false, file);
    assert.equal(call.dataFolder, dataFolder, file);
    assert.equal(call.place, place, file);
  }
  assert.deepEqual(calls.filter((call) => call.writeFiles !== false).map((call) => call.htmlFile), ['royale.html']);
});

test('generated README text documents off-only pages and the shared stat labels', () => {
  const context = {
    n: 12, events: 12, numbered: 8, offweeks: 4, highest: () => 8,
    top: { name: 'Example night', attendees: 23, date: '2026-10-01' },
    ultEvents: 8, meleeEvents: 2, redemptionEvents: 3,
    totalSets: 40, totalGames: 80, charCount: 6, enteredCount: 31,
  };
  const ub = cfg.readme(context);
  for (const { file } of offViews) assert.ok(ub.includes(`\`${file}\``), file);
  assert.match(ub, /off-weeks-only views[\s\S]*every card/i);
  for (const readme of [ub, VIEWER['monday-night-smashball'].readme(context)]) {
    assert.match(readme, /Unique lifetime players/);
    assert.match(readme, /Largest Attendance: Example night, 23 attendees, 2026-10-01/);
    assert.match(readme, /singles and doubles wins[\s\S]*separate/i);
    assert.match(readme, /top-8/);
    assert.doesNotMatch(readme, /top[- ]4|top-four/i);
    assert.match(readme, /Melee page has its own list[\s\S]*data\/melee\/global-upsets\.json[\s\S]*backfill-upsets\.mjs --game melee/);
  }
  assert.match(VIEWER['monday-night-smashball'].readme(context), /Buffalo local/);
});
