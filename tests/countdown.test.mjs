import assert from 'node:assert/strict';
import test from 'node:test';
import { countdown } from '../src/countdown.js';

test('3, 2, 1 a second apart, then whatever was waiting starts', async () => {
  const shown = [];
  const waits = [];
  const started = await countdown(n => shown.push(n), { wait: async ms => { waits.push(ms); } });
  assert.deepEqual(shown, [3, 2, 1]);
  assert.deepEqual(waits, [1000, 1000, 1000]);
  assert.equal(started, true);
});

test('leaving during the count starts nothing', async () => {
  const shown = [];
  let here = true;
  const started = await countdown(n => { shown.push(n); here = false; }, { alive: () => here, wait: async () => {} });
  assert.deepEqual(shown, [3]);
  assert.equal(started, false);
  const never = [];
  assert.equal(await countdown(n => never.push(n), { alive: () => false, wait: async () => {} }), false);
  assert.deepEqual(never, []);
});
