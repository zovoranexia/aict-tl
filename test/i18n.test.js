'use strict';
// The admin dictionaries are plain JSON keyed by English text: keep them well-formed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'public', 'admin', 'i18n');
const ph = (s) => (String(s).match(/\{\d+\}/g) || []).sort().join(',');

for (const lang of ['tet', 'pt', 'id']) {
  test(`admin dictionary ${lang}: valid, no empty values, placeholders preserved`, () => {
    const d = JSON.parse(fs.readFileSync(path.join(DIR, `${lang}.json`), 'utf8'));
    const keys = Object.keys(d);
    assert.ok(keys.length > 300, 'dictionary should cover the dashboard');
    for (const k of keys) {
      assert.ok(typeof d[k] === 'string' && d[k].trim(), `empty translation for ${k}`);
      assert.equal(ph(d[k]), ph(k), `placeholders differ for ${JSON.stringify(k)}`);
      assert.ok(!/[<>]/.test(d[k]) || /[<>]/.test(k), `markup in ${JSON.stringify(k)}`);
    }
  });
}
