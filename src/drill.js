// The pitch practice: the values it runs on, the scale patterns, where a climb starts and each round's note times.
// Pure, so node tests can check it; the live part (microphone, piano, drawing) is src/drill-runner.js.

/**
 * Starting values, all in one place, to be tuned on the phone: the band (cents either side of a target), the ladder's
 * hold, how a round is played and sung (seconds), how a sung note is judged, and how far a climb may go.
 */
export const DRILL = Object.freeze({
  band: 65, hold: 3, grace: 0.25, drain: 0.9,
  guideSeconds: 0.5, countIn: 3, beatSeconds: 0.5, noteSeconds: 0.7,
  onset: 0.2, lag: 0.15, hitRatio: 0.5,
  maxRounds: 12, failLimit: 2, startBelow: 3, ladderSteps: 5,
  minMidi: 40, maxMidi: 84, quietAfter: 0.3,
});

/** Semitones above the round's lowest note, and how many notes must be hit to pass. */
export const PATTERNS = Object.freeze({
  five: Object.freeze({ offsets: Object.freeze([0, 2, 4, 5, 7, 5, 4, 2, 0]), pass: 7 }),
  octave: Object.freeze({ offsets: Object.freeze([0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0]), pass: 12 }),
});

// Without a comfortable top, the first round's top note by voice: C4 for a lower voice, G4 for a higher one.
const START_TOP = { male: 60, female: 67 };

/** The first round's top note: three semitones under the comfortable top, or by voice type; null when neither is known. */
export function scaleStartTop(voice, voiceType) {
  if (Number.isInteger(voice?.comfortableHighMidi)) return voice.comfortableHighMidi - DRILL.startBelow;
  return START_TOP[voiceType] ?? null;
}

const span = pattern => Math.max(...PATTERNS[pattern].offsets);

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

/**
 * One sung round, note by note. A note's window leaves out the way in (`onset`) and allows for the singer and the
 * analysis being a little late (`lag`); the note is hit when at least `hitRatio` of the window's readings (silence
 * counts against it) sit inside the band. The spread is how much the in-band readings moved, in cents.
 */
export function judgeRound(targets, frames, pattern, tunables = DRILL) {
  const notes = targets.map(target => {
    const from = target.start + tunables.onset + tunables.lag;
    const to = target.end + tunables.lag;
    const inWindow = frames.filter(frame => frame.t >= from - 1e-9 && frame.t < to - 1e-9);
    const inside = inWindow.filter(frame => Number.isFinite(frame.midi) && Math.abs(centsOff(frame.midi, target.midi)) <= tunables.band);
    const ratio = inWindow.length ? inside.length / inWindow.length : 0;
    return { midi: target.midi, hit: ratio >= tunables.hitRatio, ratio, spread: spreadOf(inside.map(frame => centsOff(frame.midi, target.midi))) };
  });
  const hits = notes.filter(note => note.hit).length;
  return { notes, hits, total: notes.length, passed: hits >= PATTERNS[pattern].pass };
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
