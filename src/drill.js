// The pitch practice: the values it runs on, the scale patterns, where a climb starts and each round's note times,
// how a round is judged, and what is kept of it (numbers only, never sound).
// Pure, so node tests can check it; the live part (microphone, piano, drawing) is src/drill-runner.js.
import { RANGE_BOUNDS } from './vocal-range.js';

/**
 * Starting values, all in one place, tuned on the phone: the band (cents either side of a target), the ladder's hold,
 * how a round is played and sung (seconds; the piano plays at the pace it is sung), how the singing starts (it waits up
 * to `waitVoice` seconds for `voiceStart` readings in a row with a pitch), how a sung note is judged, how far a climb
 * may go, and how it starts from the speaking voice (`speakSeconds` of it, at least `speechMin` readings with a pitch,
 * the first round's lowest note `aboveSpeech` semitones above it).
 */
export const DRILL = Object.freeze({
  band: 80, hold: 3, grace: 0.25, drain: 0.9,
  guideSeconds: 0.6, noteSeconds: 0.6, waitVoice: 8, voiceStart: 3,
  onset: 0.2, lag: 0.15, hitRatio: 0.5,
  maxRounds: 12, failLimit: 3, startBelow: 7, ladderSteps: 5,
  minMidi: 40, maxMidi: 84, quietAfter: 0.3,
  aboveSpeech: 2, speakSeconds: 3, speechMin: 15,
});

/** Semitones above the round's lowest note, and how many notes must be hit to pass. */
export const PATTERNS = Object.freeze({
  five: Object.freeze({ offsets: Object.freeze([0, 2, 4, 5, 7, 5, 4, 2, 0]), pass: 6 }),
  octave: Object.freeze({ offsets: Object.freeze([0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0]), pass: 10 }),
});


/** When the speaking voice could not be heard, the first round's top note: seven semitones under the comfortable top, or null. */
export function scaleStartTop(voice) {
  return Number.isInteger(voice?.comfortableHighMidi) ? voice.comfortableHighMidi - DRILL.startBelow : null;
}

const span = pattern => Math.max(...PATTERNS[pattern].offsets);

/** The speaking pitch: the middle of the readings with a pitch, rounded; null when fewer than `speechMin` had one. */
export function speechPitch(readings, tunables = DRILL) {
  const voiced = readings.filter(Number.isFinite).sort((a, b) => a - b);
  return voiced.length < tunables.speechMin ? null : Math.round(voiced[Math.floor(voiced.length / 2)]);
}

/**
 * The key one mostly sings in, guessed from the speaking pitch to fill in the result's choice (changed with a tap): a
 * voice speaking below E3 (52, about 165 Hz) the lower key. Only for comparing a song's original key; null unheard.
 */
export function keyFromSpeech(speechMidi) {
  if (!Number.isFinite(speechMidi)) return null;
  return speechMidi < 52 ? 'male' : 'female';
}

/** The first round's top note when it starts from the speaking pitch: its lowest note `aboveSpeech` semitones above. */
export function speechStartTop(speechMidi, pattern, tunables = DRILL) {
  return speechMidi + tunables.aboveSpeech + span(pattern);
}

/** The round under `top`: each note's MIDI number and its time to be sung, from 0, `noteSeconds` each. */
export function roundTargets(top, pattern, tunables = DRILL) {
  const root = top - span(pattern);
  return PATTERNS[pattern].offsets.map((offset, i) => ({ midi: root + offset, start: i * tunables.noteSeconds, end: (i + 1) * tunables.noteSeconds }));
}

/** Whether every note of the round under `top` is one the piano can play. */
export function roundFits(top, pattern) {
  return top - span(pattern) >= DRILL.minMidi && top <= DRILL.maxMidi;
}

const centsOff = (midi, target) => (midi - target) * 100;
const spreadOf = cents => {
  if (!cents.length) return null;
  const mean = cents.reduce((sum, value) => sum + value, 0) / cents.length;
  return Math.round(Math.sqrt(cents.reduce((sum, value) => sum + (value - mean) ** 2, 0) / cents.length));
};

// A round whose middle reading sits this many semitones under its notes was sung an octave down (a little flat or
// late included): a lower voice often drops an octave under a high piano. It is said, never counted as hit.
const OCTAVE_BELOW = Object.freeze({ from: -15, to: -9 });

/**
 * One sung round, note by note. A note's window leaves out the way in (`onset`) and allows for the singer and the
 * analysis being a little late (`lag`); the note is hit when at least `hitRatio` of the window's readings (silence
 * counts against it) sit inside the band. The spread is how much the in-band readings moved, in cents.
 * `octaveBelow`: the round was sung an octave under the piano.
 */
export function judgeRound(targets, frames, pattern, tunables = DRILL) {
  const offsets = [];
  const notes = targets.map(target => {
    const from = target.start + tunables.onset + tunables.lag;
    const to = target.end + tunables.lag;
    const inWindow = frames.filter(frame => frame.t >= from - 1e-9 && frame.t < to - 1e-9);
    const voiced = inWindow.filter(frame => Number.isFinite(frame.midi));
    offsets.push(...voiced.map(frame => frame.midi - target.midi));
    const inside = voiced.filter(frame => Math.abs(centsOff(frame.midi, target.midi)) <= tunables.band);
    const ratio = inWindow.length ? inside.length / inWindow.length : 0;
    return { midi: target.midi, hit: ratio >= tunables.hitRatio, ratio, spread: spreadOf(inside.map(frame => centsOff(frame.midi, target.midi))) };
  });
  const hits = notes.filter(note => note.hit).length;
  const middle = offsets.sort((a, b) => a - b)[Math.floor(offsets.length / 2)];
  const octaveBelow = offsets.length > 0 && middle >= OCTAVE_BELOW.from && middle <= OCTAVE_BELOW.to;
  return { notes, hits, total: notes.length, passed: hits >= PATTERNS[pattern].pass, octaveBelow };
}

/** A climb: rounds a semitone apart, from `top` up. */
export function startClimb(top, pattern) {
  return { pattern, top, rounds: [], fails: 0, status: 'running', endReason: null };
}

const ended = (climb, endReason) => ({ ...climb, status: 'ended', endReason });

/**
 * After a round: a pass goes a semitone up, a miss repeats the round once; two misses in a row, twelve rounds, or a
 * next round the piano cannot play end the climb.
 */
export function nextClimb(climb, judged, tunables = DRILL) {
  if (climb.status !== 'running') return climb;
  const rounds = [...climb.rounds, { top: climb.top, hits: judged.hits, total: judged.total, passed: judged.passed }];
  const fails = judged.passed ? 0 : climb.fails + 1;
  const next = { ...climb, rounds, fails, top: judged.passed ? climb.top + 1 : climb.top };
  if (fails >= tunables.failLimit) return ended(next, 'limit');
  if (rounds.length >= tunables.maxRounds) return ended(next, 'done');
  if (!roundFits(next.top, climb.pattern)) return ended(next, 'range');
  return next;
}

/** The climb stopped by the singer: 'hard' (from here it is hard), 'pain', or 'left' (the screen was left). */
export function endClimb(climb, reason) {
  return climb.status === 'running' ? ended(climb, reason) : climb;
}

/** The highest round top that was passed, or null. */
export function climbTop(climb) {
  const passed = climb.rounds.filter(round => round.passed).map(round => round.top);
  return passed.length ? Math.max(...passed) : null;
}

/** What is kept of a finished climb: the rounds as numbers, why it ended, and the highest round passed. */
export function scaleRecord(climb, { id, startedAt, endedAt, day }) {
  return {
    id, kind: 'scale', day, startedAt, endedAt, endReason: climb.endReason, pattern: climb.pattern,
    rounds: climb.rounds.map(({ top, hits, total, passed }) => ({ top, hits, total, passed })), topMidi: climbTop(climb),
  };
}

const END_REASONS = ['done', 'limit', 'range', 'hard', 'pain', 'left', 'manual'];
const KEYS = {
  scale: ['id', 'kind', 'day', 'startedAt', 'endedAt', 'endReason', 'pattern', 'rounds', 'topMidi'],
  ladder: ['id', 'kind', 'day', 'startedAt', 'endedAt', 'endReason', 'goalMidi', 'steps', 'topMidi'],
};
const MAX_ROUNDS = 20;
const MAX_STEPS = 12;

/** A saved practice from storage or a backup; anything else, or any extra field, is refused. */
export function validateDrill(value, path) {
  const invalid = at => { throw new Error(`Invalid backup: ${at}`); };
  const object = (item, at) => { if (!item || typeof item !== 'object' || Array.isArray(item)) invalid(at); };
  const midi = (item, at) => { if (!Number.isInteger(item) || item < 0 || item > 127) invalid(at); };
  const exactKeys = (item, keys, at) => { const own = Object.keys(item); if (own.length !== keys.length || own.some(key => !keys.includes(key))) invalid(at); };
  const time = (item, at) => { if (typeof item !== 'string' || item.length > 64 || !Number.isFinite(Date.parse(item))) invalid(at); };
  object(value, path);
  if (!KEYS[value.kind]) invalid(`${path}.kind`);
  exactKeys(value, KEYS[value.kind], path);
  if (typeof value.id !== 'string' || !value.id.trim() || value.id.length > 512) invalid(`${path}.id`);
  const date = typeof value.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.day) ? new Date(`${value.day}T00:00:00.000Z`) : null;
  if (!date || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value.day) invalid(`${path}.day`);
  time(value.startedAt, `${path}.startedAt`);
  time(value.endedAt, `${path}.endedAt`);
  if (!END_REASONS.includes(value.endReason)) invalid(`${path}.endReason`);
  if (value.topMidi !== null) midi(value.topMidi, `${path}.topMidi`);
  if (value.kind === 'scale') {
    if (!PATTERNS[value.pattern] || !Object.hasOwn(PATTERNS, value.pattern)) invalid(`${path}.pattern`);
    if (!Array.isArray(value.rounds) || value.rounds.length > MAX_ROUNDS) invalid(`${path}.rounds`);
    value.rounds.forEach((round, i) => {
      const at = `${path}.rounds[${i}]`;
      object(round, at);
      exactKeys(round, ['top', 'hits', 'total', 'passed'], at);
      midi(round.top, `${at}.top`);
      if (!Number.isInteger(round.total) || round.total < 1 || round.total > 15) invalid(`${at}.total`);
      if (!Number.isInteger(round.hits) || round.hits < 0 || round.hits > round.total) invalid(`${at}.hits`);
      if (typeof round.passed !== 'boolean') invalid(`${at}.passed`);
    });
  } else {
    midi(value.goalMidi, `${path}.goalMidi`);
    if (!Array.isArray(value.steps) || value.steps.length > MAX_STEPS) invalid(`${path}.steps`);
    value.steps.forEach((step, i) => {
      const at = `${path}.steps[${i}]`;
      object(step, at);
      exactKeys(step, ['midi', 'passed', 'spread'], at);
      midi(step.midi, `${at}.midi`);
      if (typeof step.passed !== 'boolean') invalid(`${at}.passed`);
      if (step.spread !== null && (!Number.isInteger(step.spread) || step.spread < 0 || step.spread > 1200)) invalid(`${at}.spread`);
    });
  }
}

/** Whether a practice counts as one (a week's day, the survey's count): at least one note hit, as old lessons needed one. */
export function drillCounts(drill) {
  return drill.kind === 'ladder' ? drill.steps.some(step => step.passed) : drill.rounds.some(round => round.hits > 0);
}

/** Whether the singer said it hurt today, in a practice or in an old humming lesson: no more singing today. */
export function painToday(state, today) {
  return (state.drills ?? []).some(drill => drill.day === today && drill.endReason === 'pain')
    || (state.sessions ?? []).some(session => session.day === today && session.stopReason === 'pain');
}

/** A pain tapped by mistake, taken back: today's pain ends become a leave, and one with no round (kept only for the pain) goes. */
export function undoPain(drills, today) {
  return drills.flatMap(drill => (drill.day !== today || drill.endReason !== 'pain' ? [drill]
    : drill.rounds.length ? [{ ...drill, endReason: 'left' }] : []));
}

/**
 * What to say about the comfortable top after a practice reached `topMidi`: set it (none yet), raise it (higher than
 * saved), or only tell that today went lower (never lowered by itself). Nothing outside the range a voice can hold.
 */
export function topSuggestion(voice, topMidi) {
  if (!Number.isInteger(topMidi) || topMidi < RANGE_BOUNDS.min || topMidi > RANGE_BOUNDS.max) return null;
  if (!Number.isInteger(voice?.comfortableHighMidi)) return { kind: 'set', midi: topMidi };
  if (topMidi > voice.comfortableHighMidi) return { kind: 'raise', midi: topMidi };
  if (topMidi < voice.comfortableHighMidi) return { kind: 'lower', midi: topMidi };
  return null;
}
