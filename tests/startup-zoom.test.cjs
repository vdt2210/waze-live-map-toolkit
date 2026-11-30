const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'waze-live-map-route-toolkit.user.js'), 'utf8');
const key = 'livemapMapPosition';
assert.match(source, /\/\/ @run-at\s+document-start/);

function startup(saved, failure) {
  let stored = saved;
  const writes = [];
  const listeners = [];
  const localStorage = {
    getItem(name) {
      assert.equal(name, key);
      if (failure === 'read') throw new Error('Storage unavailable');
      return stored;
    },
    setItem(name, value) {
      assert.equal(name, key);
      if (failure === 'write') throw new Error('Storage full');
      writes.push(value);
      stored = value;
    },
  };
  vm.runInNewContext(source, {
    window: { get localStorage() {
      if (failure === 'access') throw new Error('Storage denied');
      return localStorage;
    } },
    // No documentElement exists at document-start; UI must wait for parsing.
    document: {
      readyState: 'loading',
      addEventListener(name, callback, options) { listeners.push({ name, callback, options }); },
    },
  });
  assert.equal(listeners.length, 1, 'storage failures must still schedule UI initialization');
  assert.equal(listeners[0].name, 'DOMContentLoaded');
  assert.equal(listeners[0].options.once, true);
  return { stored, writes };
}

for (const [zoom, expected] of [[19, 17], [18, 17], [100, 17], [2, 3], [0, 3], [-10, 3]]) {
  const position = { lon: 106.57366885214233, lat: 10.730897077894689, zoom, extra: { keep: true } };
  const result = startup(JSON.stringify(position));
  assert.deepEqual(JSON.parse(result.stored), { ...position, zoom: expected });
  assert.equal(result.writes.length, 1);
}
for (const zoom of [3, 12, 16.5, 17]) {
  const saved = JSON.stringify({ lon: 106.57, lat: 10.73, zoom }, null, 2);
  const result = startup(saved);
  assert.equal(result.stored, saved, 'valid zoom must preserve the stored value verbatim');
  assert.equal(result.writes.length, 0);
}
for (const saved of [null, '', '{broken', 'null', '[]', '12', '{}',
  '{"lon":106,"lat":10,"zoom":"19"}', '{"lon":106,"lat":10,"zoom":null}',
  '{"lon":106,"zoom":19}', '{"lon":106,"lat":10,"zoom":1e999}']) {
  const result = startup(saved);
  assert.equal(result.stored, saved);
  assert.equal(result.writes.length, 0, 'invalid data must be left to Waze');
}
for (const failure of ['access', 'read', 'write']) {
  const saved = '{"lon":106,"lat":10,"zoom":19}';
  assert.equal(startup(saved, failure).stored, saved);
}
console.log('PASS: saved startup zoom clamping, coordinate/extra-field preservation, valid/invalid data, denied storage and deferred UI initialization.');
