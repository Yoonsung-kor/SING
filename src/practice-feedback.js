// Practice feedback requests: a sung song's report is src/hard-spots.js (spots) with src/spot-words.js (its words);
// the AI only rephrases what the app found. The humming lesson's feedback went with the lesson (2026-11-27).
import { validateSpotsRequest } from './spot-words.js';

/** Measured times (the video's) as song times: take off the start difference (0 until it is aligned). */
export const songFrames = (frames, offset) => frames.map(frame => ({ songTime: frame.time - offset, midi: frame.midi }));

function invalid(field) { throw new Error(`bad practice request: ${field}`); }

/** The server's check of a feedback request: a sung song's spots, nothing else. */
export function validatePracticeRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('body');
  if (body.kind !== 'spots') invalid('kind');
  return validateSpotsRequest(body);
}
