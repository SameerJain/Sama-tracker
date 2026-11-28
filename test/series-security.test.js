import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ANALYTICS_TAGS, clientModal, csv, scriptJson, TRUSTED } from '../series/shared/page.mjs';
import { OUTSIDE } from '../series/shared/player-map.mjs';
import { HUB_HEADER_POLICY, IMAGES_POLICY, SERIES_HEADER_POLICY, inlineScriptHashes, pagePolicy, withPolicy, writeDeployFiles } from '../series/shared/security.mjs';

const REG = JSON.parse(readFileSync('series/series.json', 'utf8'));
const sha = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const page = (body) => `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;
const built = (body) => `<script>${TRUSTED}${body}</script>`;
const directive = (policy, name) => policy.split('; ').find((part) => part.startsWith(`${name} `)) ?? '';
const ALLOWS_ANY_SCRIPT = /'unsafe-inline'|'unsafe-eval'|'unsafe-hashes'|\*|\bhttps?:(?!\/\/)/;

test('a script hashes the way a browser reads it, whatever line endings the checkout has', () => {
  assert.deepEqual(inlineScriptHashes(built('a\r\nb\rc')), [sha('a\nb\nc')]);
});

test('a repeated script gets one hash', () => {
  assert.deepEqual(inlineScriptHashes(built('x') + built('x')), [sha('x')]);
});

test('the build\'s mark is new each run and shaped like a comment', () => {
  assert.match(TRUSTED, /^\/\*[0-9a-f]{32}\*\/$/);
});

test('a script that got into the page through a tag gets no hash', () => {
  const html = page(`<td><script>steal()</script></td>${built('go()')}<script src="x.js"></script><!--<script>`);
  assert.deepEqual(inlineScriptHashes(html), [sha('go()')]);
  const scripts = directive(pagePolicy(html), 'script-src');
  assert.ok(!scripts.includes(sha('steal()')));
});

test('a tag can\'t copy an old build\'s mark', () => {
  const old = '/*00000000000000000000000000000000*/';
  assert.deepEqual(inlineScriptHashes(`<script>${old}steal()</script>`), []);
});

test('a series page only runs the scripts it was built with', () => {
  const policy = pagePolicy(page(built('go()')));
  const scripts = directive(policy, 'script-src');
  assert.ok(scripts.includes(sha('go()')));
  assert.doesNotMatch(scripts, ALLOWS_ANY_SCRIPT);
  assert.ok(policy.startsWith("default-src 'none'"));
  for (const part of ["base-uri 'none'", "form-action 'none'"]) assert.ok(policy.includes(part));
});

test('a page with no scripts can run none', () => {
  assert.equal(directive(pagePolicy(page('')), 'script-src'), "script-src 'none'");
});

test('only a page with the map reaches outside, and only for Leaflet and its tiles', () => {
  const without = pagePolicy(page(built('go()')));
  assert.doesNotMatch(without, /unpkg|openstreetmap/);
  const withMap = pagePolicy(page(built(`load(${JSON.stringify(OUTSIDE)})`)));
  const scripts = directive(withMap, 'script-src').split(' ');
  assert.ok(scripts.includes(OUTSIDE.js));
  // the exact file: unpkg serves every package on npm
  assert.ok(!scripts.includes('https://unpkg.com'));
  assert.ok(directive(withMap, 'style-src').split(' ').includes(OUTSIDE.css));
  assert.ok(directive(withMap, 'img-src').split(' ').includes('https://tile.openstreetmap.org'));
});

test('the policy comes after the charset and before anything it covers', () => {
  const html = withPolicy(page(built('go()')));
  const at = (text) => html.indexOf(text);
  assert.ok(at('<meta charset') < at('Content-Security-Policy'));
  assert.ok(at('Content-Security-Policy') < at('<title>'));
  assert.ok(at('Content-Security-Policy') < at('<script'));
  assert.ok(at('<meta charset') < 1024);
});

test('the mark comes out of the page, and the hash matches what\'s left', () => {
  const html = withPolicy(page(built('go()')));
  assert.ok(!html.includes(TRUSTED));
  assert.ok(html.includes('<script>go()</script>'));
  assert.ok(directive(html.match(/content="([^"]+)"/)[1], 'script-src').includes(sha('go()')));
});

test('a page the policy has no place in stops the build', () => {
  assert.throws(() => withPolicy('<html><head><title>t</title></head></html>'), /charset/);
});

test('a value with a dollar sign can\'t change where the policy lands', () => {
  // String.replace would read $& and $' in a replacement as patterns
  const html = withPolicy(page(built("a='$&$`$\\'';")));
  assert.equal(html.match(/<meta http-equiv/g).length, 1);
});

test('data inside a script can\'t end the script or hide where it ends', () => {
  const hostile = { tag: '</script><script>alert(1)</script><!--<script>&', line: `a${String.fromCharCode(0x2028)}b${String.fromCharCode(0x2029)}c` };
  const text = scriptJson(hostile);
  assert.doesNotMatch(text, /[<>&]|\p{Zl}|\p{Zp}/u);
  assert.deepEqual(JSON.parse(text), hostile);
});

test('a tag in a popup can\'t stop the popup script running', () => {
  const script = clientModal({ k: { title: '<!--<script>', links: [{ u: 'u', n: '<!--<script>', d: 'd' }] } });
  for (const name of ['WINLINKS', 'WININFO']) {
    const data = script.match(new RegExp(`const ${name} = (.*?);\\n`))[1];
    assert.doesNotMatch(data, /</, name);
    assert.ok(JSON.stringify(JSON.parse(data)).includes('<!--<script>'), name);
  }
});

test('a tag can\'t run as a spreadsheet formula', () => {
  const cells = csv([['=HYPERLINK("http://x")', '@sum', '-cmd|x', '+1+2', '\tx']]).split('","');
  for (const cell of cells) assert.match(cell.replace(/^"/, ''), /^'/);
});

test('numbers and ordinary text in a csv stay as they are', () => {
  assert.equal(csv([['-5', '-5.5%', '+3', -7, 0, 'TP', '2026-11-03', null, 'a"b']]), '"-5","-5.5%","+3","-7","0","TP","2026-11-03","","a""b"');
});

test('the deploy files carry the headers and keep the build script and tokens off the site', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'deploy-files-'));
  try {
    writeDeployFiles(dir, SERIES_HEADER_POLICY, IMAGES_POLICY);
    const { headers: [all, images] } = JSON.parse(readFileSync(path.join(dir, 'vercel.json'), 'utf8'));
    const sent = Object.fromEntries(all.headers.map(({ key, value }) => [key, value]));
    assert.equal(all.source, '/(.*)');
    assert.ok(sent['Content-Security-Policy'].includes("frame-ancestors 'none'"));
    assert.equal(sent['X-Content-Type-Options'], 'nosniff');
    assert.equal(sent['X-Frame-Options'], 'DENY');
    assert.equal(sent['Cross-Origin-Opener-Policy'], 'same-origin');
    assert.ok(sent['Permissions-Policy'].includes('geolocation=()'));
    // the map's tiles need a referrer, and Vercel already sends HSTS
    assert.equal(sent['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.ok(!('Strict-Transport-Security' in sent));
    // comes second, since the last matching rule wins
    assert.equal(images.source, '/images/(.*)');
    assert.equal(images.headers[0].value, IMAGES_POLICY);
    const ignored = readFileSync(path.join(dir, '.vercelignore'), 'utf8').split('\n');
    for (const name of ['build.mjs', '.env*']) assert.ok(ignored.includes(name), name);
    writeDeployFiles(dir, HUB_HEADER_POLICY);
    assert.equal(JSON.parse(readFileSync(path.join(dir, 'vercel.json'), 'utf8')).headers.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('nothing on a chart SVG can run', () => {
  assert.ok(IMAGES_POLICY.startsWith("default-src 'none'"));
  assert.doesNotMatch(IMAGES_POLICY, /script-src/);
});

test('the hub runs only its own files and asks only Slippi', () => {
  assert.equal(directive(HUB_HEADER_POLICY, 'script-src'), "script-src 'self'");
  assert.equal(directive(HUB_HEADER_POLICY, 'style-src'), "style-src 'self'");
  assert.equal(directive(HUB_HEADER_POLICY, 'connect-src'), "connect-src 'self' https://internal.slippi.gg");
  assert.ok(HUB_HEADER_POLICY.includes("frame-ancestors 'none'"));
  assert.doesNotMatch(HUB_HEADER_POLICY, /unsafe/);
});

test('the hub has nothing its policy would block', () => {
  for (const file of ['web/index.html', 'web/app.js']) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /\sstyle="|<style|\son[a-z]+="/, file);
  }
  assert.doesNotMatch(readFileSync('web/index.html', 'utf8'), /<script(?![^>]*\bsrc=)/);
});

const builtPages = Object.values(REG).flatMap(({ outDir }) => readdirSync(outDir).filter((name) => name.endsWith('.html')).map((name) => path.join(outDir, name)));

test('every series has built pages to check', () => {
  assert.ok(builtPages.length >= Object.keys(REG).length);
});

test('analytics allows its one file and where it reports, on the site\'s own address', () => {
  const site = 'https://ub.example';
  const html = withPolicy(page(ANALYTICS_TAGS), { analytics: site });
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  const scripts = directive(policy, 'script-src');
  assert.ok(scripts.includes(`${site}/_vercel/insights/script.js`));
  assert.equal(directive(policy, 'connect-src'), `connect-src ${site}/_vercel/insights/`);
  // the file and not the whole site, and vercel's little queue goes through the same hash as every other script
  assert.doesNotMatch(scripts, ALLOWS_ANY_SCRIPT);
  assert.doesNotMatch(scripts, /'self'/);
  const [, queue] = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scripts.includes(sha(queue)));
  assert.match(queue, /window\.vaq/);
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'));
});

test('a page only saying the path gets no analytics allowed, since anyone can type into a tag', () => {
  const policy = pagePolicy(page('<script defer src="https://evil.example/_vercel/insights/script.js"></script>'));
  assert.equal(directive(policy, 'script-src'), "script-src 'none'");
  assert.equal(directive(policy, 'connect-src'), '');
});

const ANALYTICS_TAG = '<script defer src="/_vercel/insights/script.js"></script>';

test('every page of both series has analytics, reporting only to its own site', () => {
  for (const { outDir, url } of Object.values(REG)) {
    const pages = builtPages.filter((file) => file.startsWith(`${outDir}${path.sep}`));
    assert.ok(pages.length, outDir);
    for (const file of pages) {
      const html = readFileSync(file, 'utf8');
      assert.ok(html.includes(ANALYTICS_TAG), file);
      const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
      assert.ok(directive(policy, 'script-src').split(' ').includes(`${url}/_vercel/insights/script.js`), file);
      assert.equal(directive(policy, 'connect-src'), `connect-src ${url}/_vercel/insights/`, file);
    }
  }
});

test('the hub has analytics too, with its queue in a file since its policy allows no inline script', () => {
  assert.ok(readFileSync('web/index.html', 'utf8').includes(ANALYTICS_TAG));
  assert.match(readFileSync('web/app.js', 'utf8'), /globalThis\.va = globalThis\.va \|\|/);
  // its own files and its own address are already allowed, so nothing about the policy had to loosen
  assert.equal(directive(HUB_HEADER_POLICY, 'script-src'), "script-src 'self'");
  assert.ok(directive(HUB_HEADER_POLICY, 'connect-src').split(' ').includes("'self'"));
});

for (const file of builtPages) {
  test(`${file} carries a policy that fits it`, () => {
    const html = readFileSync(file, 'utf8');
    const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
    assert.ok(meta, 'no policy: rebuild with node series/build-all.mjs');
    assert.ok(meta.index < html.indexOf('<script'));
    const scripts = directive(meta[1], 'script-src');
    assert.doesNotMatch(scripts, ALLOWS_ANY_SCRIPT);
    // hashed here rather than through the builder, so a script missing TRUSTED shows up as one the page would block
    for (const [, body] of html.matchAll(/<script>([\s\S]*?)<\/script\s*>/gi)) {
      assert.ok(scripts.includes(sha(body.replace(/\r\n?/g, '\n'))), `blocked script: ${body.slice(0, 60)}`);
    }
    assert.doesNotMatch(html, /\/\*[0-9a-f]{32}\*\//, 'the build\'s mark should be gone');
    // the policy would stop these dead with no error anyone sees, so they have to be addEventListener or .onclick
    assert.doesNotMatch(html, /\son(click|change|input|load|error|submit|keydown|keyup|mouseover|toggle)=["']?/);
    assert.doesNotMatch(html, /href=["']?javascript:/i);
  });
}

for (const outDir of [...Object.values(REG).map((cfg) => cfg.outDir), 'web']) {
  test(`${outDir} deploys with its headers`, () => {
    const { headers } = JSON.parse(readFileSync(path.join(outDir, 'vercel.json'), 'utf8'));
    const policy = headers[0].headers.find(({ key }) => key === 'Content-Security-Policy').value;
    assert.ok(policy.includes("frame-ancestors 'none'"));
    assert.ok(readFileSync(path.join(outDir, '.vercelignore'), 'utf8').includes('build.mjs'));
  });
}
