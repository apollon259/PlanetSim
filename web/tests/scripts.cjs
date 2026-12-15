// Resolve the actual built script by its source name in the corresponding template.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function scripts(html, context) {
  const template = fs.readFileSync(path.join(__dirname, '../src', context, 'index.html.in'), 'utf8');
  const blocks = (text) => [...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const source = blocks(template);
  const compiled = blocks(html);
  assert.equal(compiled.length, source.length, 'Rebuild web/dist/PlanetSim.html');
  const named = new Map();
  source.forEach(([_, attrs, body], i) => {
    assert.equal(compiled[i][1], attrs);
    if (attrs.includes('text/plain')) return;
    const match = body.trim().match(/^\{\{(.+?)\}\}$/);
    assert.ok(match, 'Expected one source per script');
    assert.ok(!named.has(match[1]), match[1]);
    named.set(match[1], compiled[i][2]);
  });
  return (names) =>
    names.map((name) => {
      assert.ok(named.has(name), 'Missing script ' + name);
      return named.get(name);
    });
}

function viewerHTML(html) {
  return Buffer.from(html.match(/id="__viewer64"[^>]*>([\s\S]*?)<\/script>/)[1], 'base64').toString('utf8');
}
module.exports = { scripts, viewerHTML };
