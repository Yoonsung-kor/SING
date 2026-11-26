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
