// tags, tournament names and venues are text anyone can write, and these pages print them. escaping keeps them text, and each
// page's policy keeps one that slipped through from running
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { csv } from '../../series/page/page.mjs';
import { OUTSIDE } from '../../series/page/player-map.mjs';
import { ANALYTICS_TAGS, popupScript, scriptJson, TRUSTED } from '../../series/page/scripts.mjs';
import {
  IMAGES_POLICY, SERIES_HEADER_POLICY, inlineScriptHashes, pagePolicy, withPolicy, writeDeployFiles,
} from '../../series/page/security.mjs';
import { readRegistry } from '../../series/shared/files.mjs';
import { BUILT, readPage } from '../helpers/built-pages.js';
import { quiet } from '../helpers/series-startgg.js';
import { tempFolder } from '../helpers/temp-folder.js';

const sha = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const page = (body) => `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;
const built = (script) => `<script>${TRUSTED}${script}</script>`;
// one part of a policy, as the list of what it allows
const allowed = (policy, name) => policy.split('; ').find((part) => part.startsWith(`${name} `))?.split(' ').slice(1);
const POLICY = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/;
const policyOf = (html) => html.match(POLICY)[1];
const ANY_SCRIPT = /'unsafe-inline'|'unsafe-eval'|'unsafe-hashes'|'self'|\*|\bhttps?:(?!\/\/)/;

test('a page runs the scripts it was built with and nothing else', () => {
  const policy = pagePolicy(page(built('go()')));
  assert.deepEqual(allowed(policy, 'script-src'), [sha('go()')]);
  for (const part of ["default-src 'none'", "base-uri 'none'", "form-action 'none'"]) assert.ok(policy.includes(part), part);
  assert.doesNotMatch(policy, /unpkg|openstreetmap/);
  assert.deepEqual(allowed(pagePolicy(page('')), 'script-src'), ["'none'"]);
  // a browser reads every line ending as \n before it hashes, whatever the checkout has, and a repeated script is one hash
  assert.deepEqual(inlineScriptHashes(built('a\r\nb\rc') + built('a\nb\nc')), [sha('a\nb\nc')]);
});

test('a script that got into the page through a tag gets no hash, an old build\'s mark copied included', () => {
  const old = `/*${'0'.repeat(32)}*/`;
  assert.equal(TRUSTED.length, old.length);
  const html = page(
    `<td><script>steal()</script><script>${old}steal()</script></td>${built('go()')}<script src="x.js"></script><!--<script>`,
  );
  assert.deepEqual(allowed(pagePolicy(html), 'script-src'), [sha('go()')]);
});

test('only a page with the map reaches outside, and only for Leaflet and its tiles', () => {
  const policy = pagePolicy(page(built(`load(${JSON.stringify(OUTSIDE)})`)));
  // the exact file: unpkg serves every package on npm
  assert.deepEqual(allowed(policy, 'script-src').slice(1), [OUTSIDE.js]);
  assert.deepEqual(allowed(policy, 'style-src'), ["'unsafe-inline'", OUTSIDE.css]);
  assert.deepEqual(allowed(policy, 'img-src'), ["'self'", 'data:', 'https://tile.openstreetmap.org']);
});

test('the policy goes after the charset and ahead of the rest, with the build\'s mark gone', (t) => {
  // String.replace would read $& and $' in a replacement as patterns
  const script = "a='$&$`$\\'';";
  const html = withPolicy(page(built(script)));
  assert.ok(html.includes(`<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policyOf(html)}"><title>`));
  assert.ok(html.includes(`<script>${script}</script>`));
  assert.ok(allowed(policyOf(html), 'script-src').includes(sha(script)));
  assert.equal(html.match(/<meta http-equiv/g).length, 1);
  assert.throws(() => withPolicy('<html><head><title>t</title></head></html>'), /charset/);
  // the browser blocks a script without the mark, and the build says why
  const said = quiet(t);
  withPolicy(page('<script>new()</script>'));
  assert.match(said[0], /1 inline script\(s\) without the build's mark/);
});

test('analytics allows its one file and where it reports, going by the config and never the page', () => {
  const site = 'https://ub.example';
  const html = withPolicy(page(ANALYTICS_TAGS), { analytics: site });
  const [, queue] = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.deepEqual(allowed(policyOf(html), 'script-src'), [sha(queue), `${site}/_vercel/insights/script.js`]);
  assert.deepEqual(allowed(policyOf(html), 'connect-src'), [`${site}/_vercel/insights/`]);
  const typed = pagePolicy(page('<script defer src="https://evil.example/_vercel/insights/script.js"></script>'));
  assert.deepEqual([allowed(typed, 'script-src'), allowed(typed, 'connect-src')], [["'none'"], undefined]);
});

test('data inside a script can\'t end the script or hide where it ends', () => {
  const hostile = {
    tag: '</script><script>alert(1)</script><!--<script>&',
    line: `a${String.fromCharCode(0x2028)}b${String.fromCharCode(0x2029)}c`,
  };
  const text = scriptJson(hostile);
  assert.doesNotMatch(text, /[<>&]|\p{Zl}|\p{Zp}/u);
  assert.deepEqual(JSON.parse(text), hostile);
  const script = popupScript({
    k: { title: '<!--<script>', links: [{ u: 'u', n: '<!--<script>' }], sets: [{ link: { u: 'u' }, id: 1, text: '</script>' }] },
  });
  assert.equal(script.match(/<!--|<\/?script>/g).length, 2);
});

test('a tag can\'t run as a spreadsheet formula, and numbers and ordinary text stay as they are', () => {
  assert.equal(
    csv([['=HYPERLINK("http://x")', '@sum', '-cmd|x', '+1+2', '\tx']]),
    `"'=HYPERLINK(""http://x"")","'@sum","'-cmd|x","'+1+2","'\tx"`,
  );
  assert.equal(
    csv([['-5', '-5.5%', '+3', -7, 0, 'TP', '2026-11-03', null, 'a"b']]),
    '"-5","-5.5%","+3","-7","0","TP","2026-11-03","","a""b"',
  );
});

test('the deploy files carry the headers and keep the build script and tokens off the site', (t) => {
  const dir = tempFolder(t);
  const filesIn = (folder) => {
    const read = (name) => readFileSync(path.join(folder, name), 'utf8');
    return { ignored: read('.vercelignore').split('\n'), rules: JSON.parse(read('vercel.json')).headers };
  };
  writeDeployFiles(dir, SERIES_HEADER_POLICY, IMAGES_POLICY);
  const { ignored, rules } = filesIn(dir);
  const [all, images] = rules.map(({ source, headers }) => ({
    source,
    ...Object.fromEntries(headers.map(({ key, value }) => [key, value])),
  }));
  assert.equal(all.source, '/(.*)');
  assert.match(all['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.deepEqual(
    [all['X-Content-Type-Options'], all['X-Frame-Options'], all['Cross-Origin-Opener-Policy']],
    ['nosniff', 'DENY', 'same-origin'],
  );
  assert.match(all['Permissions-Policy'], /geolocation=\(\)/);
  // the map's tiles need a referrer, and Vercel already sends HSTS
  assert.equal(all['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.ok(!('Strict-Transport-Security' in all));
  // comes second, since the last matching rule wins. nothing on a chart SVG can run
  assert.deepEqual(images, { source: '/images/(.*)', 'Content-Security-Policy': IMAGES_POLICY });
  assert.match(IMAGES_POLICY, /^default-src 'none'/);
  assert.doesNotMatch(IMAGES_POLICY, /script-src/);
  for (const name of ['build.mjs', '.env*']) assert.ok(ignored.includes(name), name);
  // and every site has them
  for (const { outDir } of Object.values(readRegistry())) assert.deepEqual(filesIn(outDir), { ignored, rules }, outDir);
});

test('every built page carries a policy that fits it, with analytics reporting only to its own site', () => {
  for (const file of BUILT) {
    const { url } = Object.values(readRegistry()).find(({ outDir }) => file.startsWith(`${outDir}/`));
    const html = readPage(file);
    const policy = policyOf(html);
    const scripts = allowed(policy, 'script-src');
    assert.ok(html.search(POLICY) < html.indexOf('<script'), file);
    assert.doesNotMatch(scripts.join(' '), ANY_SCRIPT, file);
    // hashed here rather than through the builder, so a script missing TRUSTED shows up as one the page would block
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script\s*>/gi)].map(([, body]) => body.replace(/\r\n?/g, '\n'));
    for (const body of inline) assert.ok(scripts.includes(sha(body)), `${file} blocks ${body.slice(0, 60)}`);
    assert.doesNotMatch(html, /\/\*[0-9a-f]{32}\*\//, `${file} still has the build's mark`);
    // the policy would stop these dead with no error anyone sees, so they have to be addEventListener or .onclick
    assert.doesNotMatch(
      html,
      /\son(click|change|input|load|error|submit|keydown|keyup|mouseover|toggle)=["']?|href=["']?javascript:/i,
      file,
    );
    // a page never reads its own address, so nothing in a shared link can reach it
    assert.doesNotMatch(inline.join('\n'), /location\.(search|hash|href)|document\.(URL|referrer)/, file);
    assert.ok(html.includes('<script defer src="/_vercel/insights/script.js"></script>'), file);
    assert.ok(scripts.includes(`${url}/_vercel/insights/script.js`), file);
    assert.deepEqual(allowed(policy, 'connect-src'), [`${url}/_vercel/insights/`], file);
  }
});
