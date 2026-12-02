// The first-use guide on home: three steps, each done when the records already show it (nothing new is stored).
// Pure, so node tests can check it; src/views.js draws it.
import { drillCounts } from './drill.js';

/** The scale climb with a note hit, a comfortable top saved (any way), a song kept: in this order. */
export function guideSteps(state) {
  return [
    { id: 'scale', done: (state.drills ?? []).some(drillCounts) },
    { id: 'top', done: Number.isInteger(state.settings?.voice?.comfortableHighMidi) },
    { id: 'song', done: (state.songs ?? []).length > 0 },
  ];
}
