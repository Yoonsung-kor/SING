import assert from 'node:assert/strict';
import test from 'node:test';
import { DRILL, PATTERNS, scaleStartTop, speechPitch, speechStartTop, keyFromSpeech, roundTargets, roundFits, judgeRound, startClimb, nextClimb, endClimb, climbTop, scaleRecord, validateDrill, drillCounts, painToday, topSuggestion, undoPain } from '../src/drill.js';
import { sing } from './helpers/frames.mjs';

test('the tunables and patterns are the spec\'s values', () => {
  assert.ok(Object.isFrozen(DRILL) && Object.isFrozen(PATTERNS));
  assert.equal(DRILL.band, 80, 'eased: the real rounds sung on pitch scored 7, 6 and 8 of 9 at ±65');
  assert.equal(DRILL.hitRatio, 0.5, 'at 0.4 a singer a whole note behind would hit every note');
  assert.equal(DRILL.hold, 3);
  assert.equal(DRILL.drain, 0.9);
  assert.equal(DRILL.noteSeconds, 0.6);
  assert.equal(DRILL.guideSeconds, DRILL.noteSeconds, 'the piano plays at the pace it is sung');
  assert.equal(DRILL.waitVoice, 8);
  assert.equal(DRILL.voiceStart, 3);
  assert.equal(DRILL.aboveSpeech, 2);
  assert.equal(DRILL.speakSeconds, 3);
  assert.equal(DRILL.speechMin, 15);
  assert.ok(!('countIn' in DRILL) && !('beatSeconds' in DRILL), 'the voice starts the singing, not a count');
  assert.equal(DRILL.maxRounds, 12);
  assert.equal(DRILL.failLimit, 3, 'three chances at a height');
  assert.deepEqual(PATTERNS.five, { offsets: [0, 2, 4, 5, 7, 5, 4, 2, 0], pass: 5 }, 'eased again on 12/3: 6 of 9 still felt like a challenge, not a try');
  assert.equal(PATTERNS.octave.offsets.length, 15);
  assert.equal(PATTERNS.octave.pass, 8, "more than half, as with five");
});

test('without a speaking pitch, the first round tops out seven semitones under the comfortable top, or not at all', () => {
  assert.equal(scaleStartTop({ comfortableHighMidi: 69 }), 62);
  assert.equal(scaleStartTop(null), null);
  assert.equal(scaleStartTop({}), null);
});

test('the speaking pitch is the middle of its readings, rounded; too few readings are none', () => {
  assert.equal(speechPitch(Array(15).fill(45.2)), 45);
  assert.equal(speechPitch([44, 45, 46, 47, 60].flatMap(midi => [midi, midi, midi])), 46, 'a few high words do not move it');
  assert.equal(speechPitch([...Array(14).fill(45), ...Array(20).fill(null)]), null, 'fourteen readings with a pitch are too few');
  assert.equal(speechPitch([]), null);
});

test('a climb ended to type the top by hand is a valid record', () => {
  const record = scaleRecord(endClimb(nextClimb(startClimb(60, 'five'), { hits: 3, total: 9, passed: false }), 'manual'), { id: 'm', startedAt: '2026-12-03T10:00:00.000Z', endedAt: '2026-12-03T10:01:00.000Z', day: '2026-12-03' });
  assert.equal(record.endReason, 'manual');
  assert.doesNotThrow(() => validateDrill(record, 'drills[0]'));
});

test('a pain tapped by mistake is taken back: today\'s pain ends become a leave, an empty one goes', () => {
  const at = (id, day, endReason, rounds) => ({ id, kind: 'scale', day, startedAt: `${day}T10:00:00.000Z`, endedAt: `${day}T10:01:00.000Z`, endReason, pattern: 'five', rounds, topMidi: null });
  const round = { top: 60, hits: 3, total: 9, passed: false };
  const drills = [at('a', '2026-12-02', 'pain', []), at('b', '2026-12-02', 'pain', [round]), at('c', '2026-12-01', 'pain', []), at('d', '2026-12-02', 'hard', [round])];
  const after = undoPain(drills, '2026-12-02');
  assert.deepEqual(after.map(d => `${d.id}:${d.endReason}`), ['b:left', 'c:pain', 'd:hard']);
  assert.equal(painToday({ drills: after, sessions: [] }, '2026-12-02'), false);
  assert.deepEqual(undoPain(drills, '2026-12-03'), drills, 'another day is left alone');
});

test('the key one mostly sings in is guessed from the speaking pitch, below E3 the lower one', () => {
  assert.equal(keyFromSpeech(45), 'male');
  assert.equal(keyFromSpeech(51), 'male');
  assert.equal(keyFromSpeech(52), 'female');
  assert.equal(keyFromSpeech(57), 'female');
  assert.equal(keyFromSpeech(null), null);
  assert.equal(keyFromSpeech(undefined), null);
});

test('the first round starts two semitones above the speaking pitch', () => {
  assert.equal(speechStartTop(45, 'five'), 54);
  assert.equal(speechStartTop(45, 'octave'), 59);
  assert.equal(roundFits(speechStartTop(30, 'five'), 'five'), false, 'a very low voice is moved inside the piano by the app');
});

test('a climb left or hurt before its first round keeps nothing but the rest day', () => {
  const record = scaleRecord(endClimb(startClimb(null, 'five'), 'pain'), { id: 'x', startedAt: '2026-12-02T10:00:00.000Z', endedAt: '2026-12-02T10:00:05.000Z', day: '2026-12-02' });
  assert.deepEqual(record.rounds, []);
  assert.equal(record.topMidi, null);
  assert.doesNotThrow(() => validateDrill(record, 'drills[0]'));
});

test('a round is the pattern under its top, one note every 0.6 s from 0', () => {
  const five = roundTargets(67, 'five');
  assert.deepEqual(five.map(n => n.midi), [60, 62, 64, 65, 67, 65, 64, 62, 60]);
  assert.deepEqual([five[0].start, five[0].end, five[8].end].map(x => Math.round(x * 100) / 100), [0, 0.6, 5.4]);
  assert.deepEqual(roundTargets(72, 'octave').map(n => n.midi).slice(0, 8), [60, 62, 64, 65, 67, 69, 71, 72]);
});

test('a round fits only inside the piano\'s notes', () => {
  assert.equal(roundFits(84, 'five'), true);
  assert.equal(roundFits(85, 'five'), false);
  assert.equal(roundFits(46, 'five'), false, 'root 39 is under 40');
  assert.equal(roundFits(47, 'five'), true);
});

// A sung take as the runner hands it over: { t, midi } every 40 ms from the start of singing.
const frames = parts => sing(parts, { hop: 0.04 }).map(f => ({ t: f.songTime, midi: f.midi }));
const sung = (targets, shift = 0, cents = 0) => frames([{ d: shift, midi: null }, ...targets.map(n => ({ d: n.end - n.start, midi: n.midi + cents / 100 }))]);

test('every note sung on time and in tune passes the round', () => {
  const targets = roundTargets(67, 'five');
  const r = judgeRound(targets, sung(targets), 'five');
  assert.deepEqual([r.hits, r.total, r.passed], [9, 9, true]);
  assert.equal(r.notes[0].spread, 0);
  assert.equal(r.notes[0].midi, 60);
});

test('a singer 0.2 s late still hits; a whole note (0.6 s) late misses nearly all', () => {
  const targets = roundTargets(67, 'five');
  assert.equal(judgeRound(targets, sung(targets, 0.2), 'five').hits, 9);
  assert.ok(judgeRound(targets, sung(targets, 0.6), 'five').hits <= 2);
});

test('a round sung an octave under the piano, even a little flat, is said so and hits nothing', () => {
  const targets = roundTargets(67, 'five');
  const under = judgeRound(targets, sung(targets, 0, -1200), 'five');
  assert.deepEqual([under.hits, under.octaveBelow], [0, true]);
  assert.equal(judgeRound(targets, sung(targets, 0.3, -1350), 'five').octaveBelow, true, 'late and flat as on the phone');
  assert.equal(judgeRound(targets, sung(targets), 'five').octaveBelow, false);
  assert.equal(judgeRound(targets, sung(targets, 0, -500), 'five').octaveBelow, false, 'a fourth under is not an octave');
  assert.equal(judgeRound(targets, frames([{ d: 6, midi: null }]), 'five').octaveBelow, false, 'silence is not under');
});

test('75 cents off is inside the 80-cent band; 95 cents off is not', () => {
  const targets = roundTargets(67, 'five');
  assert.equal(judgeRound(targets, sung(targets, 0, 75), 'five').hits, 9);
  assert.equal(judgeRound(targets, sung(targets, 0, 95), 'five').hits, 0);
});

test('silence is no hit, and one octave slip inside a note does not turn it', () => {
  const targets = roundTargets(67, 'five');
  const silent = judgeRound(targets, frames([{ d: 6.5, midi: null }]), 'five');
  assert.equal(silent.hits, 0);
  assert.equal(silent.notes[0].spread, null);
  const slipped = sung(targets).map((f, i) => (i === 12 ? { ...f, midi: f.midi + 12 } : f));
  assert.equal(judgeRound(targets, slipped, 'five').hits, 9);
});

test('five of nine passes; four does not', () => {
  const targets = roundTargets(67, 'five');
  const wrongFrom = k => sung(targets).map(f => (f.t >= targets[k].start ? { ...f, midi: f.midi + 3 } : f));
  assert.equal(judgeRound(targets, wrongFrom(5), 'five').passed, true);
  assert.equal(judgeRound(targets, wrongFrom(4), 'five').passed, false);
});

test('the climb goes a semitone up on a pass, stays on a miss, ends after three misses in a row', () => {
  let c = startClimb(66, 'five');
  assert.deepEqual([c.pattern, c.top, c.rounds, c.fails, c.status, c.endReason], ['five', 66, [], 0, 'running', null]);
  c = nextClimb(c, { hits: 9, total: 9, passed: true });
  assert.equal(c.top, 67);
  c = nextClimb(c, { hits: 5, total: 9, passed: false });
  assert.deepEqual([c.top, c.fails, c.status], [67, 1, 'running']);
  c = nextClimb(c, { hits: 8, total: 9, passed: true });
  assert.deepEqual([c.top, c.fails], [68, 0]);
  c = nextClimb(c, { hits: 2, total: 9, passed: false });
  c = nextClimb(c, { hits: 3, total: 9, passed: false });
  assert.deepEqual([c.top, c.fails, c.status], [68, 2, 'running'], 'two misses still leave a chance');
  c = nextClimb(c, { hits: 4, total: 9, passed: false });
  assert.deepEqual([c.status, c.endReason, climbTop(c)], ['ended', 'limit', 67]);
  assert.deepEqual(c.rounds.map(r => [r.top, r.hits, r.passed]), [[66, 9, true], [67, 5, false], [67, 8, true], [68, 2, false], [68, 3, false], [68, 4, false]]);
});

test('the climb ends at twelve rounds, at the piano\'s top, or when asked; an ended climb stays ended', () => {
  let c = startClimb(60, 'five');
  for (let i = 0; i < 12; i++) c = nextClimb(c, { hits: 9, total: 9, passed: true });
  assert.deepEqual([c.endReason, c.rounds.length, climbTop(c)], ['done', 12, 71]);
  assert.equal(nextClimb(c, { hits: 9, total: 9, passed: true }), c, 'nothing after the end');
  assert.equal(nextClimb(startClimb(84, 'five'), { hits: 9, total: 9, passed: true }).endReason, 'range');
  const hard = endClimb(startClimb(66, 'five'), 'hard');
  assert.deepEqual([hard.status, hard.endReason, climbTop(hard)], ['ended', 'hard', null]);
  assert.equal(endClimb(hard, 'pain').endReason, 'hard');
});

const META = { id: 'd1', startedAt: '2026-11-27T10:00:00.000Z', endedAt: '2026-11-27T10:03:00.000Z', day: '2026-11-27' };

test('a scale record keeps numbers only and passes its own check', () => {
  let c = nextClimb(startClimb(66, 'five'), { hits: 9, total: 9, passed: true });
  c = endClimb(c, 'hard');
  const r = scaleRecord(c, META);
  assert.deepEqual(Object.keys(r).sort(), ['day', 'endReason', 'endedAt', 'id', 'kind', 'pattern', 'rounds', 'startedAt', 'topMidi']);
  assert.deepEqual([r.kind, r.topMidi, r.endReason, r.pattern, r.rounds.length], ['scale', 66, 'hard', 'five', 1]);
  assert.doesNotThrow(() => validateDrill(r, 'drills[0]'));
  assert.throws(() => validateDrill({ ...r, audio: 'x' }, 'drills[0]'), /Invalid backup/);
  assert.throws(() => validateDrill({ ...r, rounds: [{ top: 66, hits: 10, total: 9, passed: true }] }, 'd'), /Invalid backup/);
  assert.throws(() => validateDrill({ ...r, endReason: 'bored' }, 'd'), /Invalid backup/);
  assert.throws(() => validateDrill({ ...r, pattern: 'six' }, 'd'), /Invalid backup/);
  assert.throws(() => validateDrill({ ...r, day: '2026-13-01' }, 'd'), /Invalid backup/);
  assert.throws(() => validateDrill({ ...r, topMidi: 66.5 }, 'd'), /Invalid backup/);
  assert.throws(() => validateDrill({ ...r, rounds: Array.from({ length: 21 }, () => r.rounds[0]) }, 'd'), /Invalid backup/);
});

test('a ladder record has its own shape and the same check', () => {
  const ladder = { id: 'd2', kind: 'ladder', day: '2026-11-27', startedAt: META.startedAt, endedAt: META.endedAt, endReason: 'done', goalMidi: 71, steps: [{ midi: 67, passed: true, spread: 12 }, { midi: 68, passed: false, spread: null }], topMidi: 67 };
  assert.doesNotThrow(() => validateDrill(ladder, 'drills[1]'));
  assert.throws(() => validateDrill({ ...ladder, pattern: 'five' }, 'd'), /Invalid backup/);
  assert.throws(() => validateDrill({ ...ladder, steps: [{ midi: 67, passed: 'yes', spread: null }] }, 'd'), /Invalid backup/);
  assert.throws(() => validateDrill({ ...ladder, steps: Array.from({ length: 13 }, () => ladder.steps[0]) }, 'd'), /Invalid backup/);
});

test('only a practice with a note hit counts; pain today is found in drills and old sessions', () => {
  const base = { id: 'd', kind: 'scale', day: '2026-11-27', startedAt: META.startedAt, endedAt: META.endedAt, endReason: 'hard', pattern: 'five', topMidi: null };
  assert.equal(drillCounts({ ...base, rounds: [{ top: 66, hits: 0, total: 9, passed: false }] }), false);
  assert.equal(drillCounts({ ...base, rounds: [{ top: 66, hits: 3, total: 9, passed: false }] }), true);
  assert.equal(drillCounts({ id: 'l', kind: 'ladder', steps: [{ midi: 67, passed: false, spread: null }] }), false);
  assert.equal(drillCounts({ id: 'l', kind: 'ladder', steps: [{ midi: 67, passed: true, spread: 8 }] }), true);
  const hurt = { ...base, rounds: [], endReason: 'pain' };
  assert.equal(painToday({ drills: [hurt], sessions: [] }, '2026-11-27'), true);
  assert.equal(painToday({ drills: [hurt], sessions: [] }, '2026-11-28'), false);
  assert.equal(painToday({ drills: [], sessions: [{ day: '2026-11-27', stopReason: 'pain' }] }, '2026-11-27'), true);
  assert.equal(painToday({ sessions: [] }, '2026-11-27'), false, 'a state from before drills');
});

test('the top suggestion sets, raises, or only tells a lower day', () => {
  assert.deepEqual(topSuggestion(null, 69), { kind: 'set', midi: 69 });
  assert.deepEqual(topSuggestion({ comfortableHighMidi: 67 }, 69), { kind: 'raise', midi: 69 });
  assert.deepEqual(topSuggestion({ comfortableHighMidi: 69 }, 67), { kind: 'lower', midi: 67 });
  assert.equal(topSuggestion({ comfortableHighMidi: 69 }, 69), null);
  assert.equal(topSuggestion({ comfortableHighMidi: 69 }, null), null);
  assert.equal(topSuggestion(null, 50), null, 'below the range a voice can hold');
});
