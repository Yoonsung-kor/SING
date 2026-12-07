import assert from 'node:assert/strict';
import test from 'node:test';
import { momentOf, isMoment, momentWords } from '../src/moment.js';

const at = (month, day, hour, minute = 0) => momentOf(new Date(2026, month - 1, day, hour, minute));

test('seasons follow Korean months: spring 3-5, summer 6-8, autumn 9-11, winter 12-2', () => {
  assert.deepEqual([at(2, 28, 12), at(3, 1, 12), at(5, 31, 12), at(6, 1, 12), at(8, 31, 12), at(9, 1, 12), at(11, 30, 12), at(12, 1, 12), at(1, 15, 12)].map(m => m.season),
    ['winter', 'spring', 'spring', 'summer', 'summer', 'autumn', 'autumn', 'winter', 'winter']);
});

test('times of day: morning 5-11, afternoon 11-17, evening 17-21, night otherwise', () => {
  assert.deepEqual([at(12, 7, 4, 59), at(12, 7, 5), at(12, 7, 10, 59), at(12, 7, 11), at(12, 7, 16, 59), at(12, 7, 17), at(12, 7, 20, 59), at(12, 7, 21), at(12, 7, 0)].map(m => m.timeOfDay),
    ['night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night', 'night']);
});

test('the phone\'s own clock decides: 12/7 at 7:30 pm is a winter evening', () => {
  assert.deepEqual(at(12, 7, 19, 30), { season: 'winter', timeOfDay: 'evening' });
});

test('a moment is exactly a known season and a known time of day, nothing more', () => {
  assert.equal(isMoment({ season: 'winter', timeOfDay: 'night' }), true);
  for (const bad of [null, 'winter', [], { season: 'monsoon', timeOfDay: 'night' }, { season: 'winter', timeOfDay: 'noon' }, { season: 'winter' },
    { season: 'winter', timeOfDay: 'night', city: 'Seoul' }]) assert.equal(isMoment(bad), false, JSON.stringify(bad));
});

test('moment words are short Korean: 겨울 저녁', () => {
  assert.equal(momentWords({ season: 'winter', timeOfDay: 'evening' }), '겨울 저녁');
  assert.equal(momentWords({ season: 'spring', timeOfDay: 'afternoon' }), '봄 낮');
  assert.equal(momentWords({ season: 'x', timeOfDay: 'evening' }), '');
  assert.equal(momentWords(undefined), '');
});
