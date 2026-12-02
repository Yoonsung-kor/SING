// Days and weeks of practice, the old humming lessons kept in the records (read only since 2026-11-27), and the
// activities that mark a day.
export function localDay(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function weekDays(date = new Date()) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setDate(day.getDate() + index);
    return localDay(day);
  });
}

export function finishLesson(session, reason = 'user') {
  if (session.status === 'finished') return session;
  return { ...session, status: 'finished', phase: 'result', stopReason: reason };
}

/** A humming lesson left unfinished from before the pitch practice: kept once as interrupted, and the draft cleared. */
export function retireDraft(state) {
  if (!state.draft) return state;
  const retired = finishLesson(state.draft, 'interrupted');
  return { ...state, sessions: [...state.sessions.filter(session => session.id !== retired.id), retired], draft: null };
}

export function summarizeLesson(session) {
  const counts = new Map();
  for (const attempt of session.attempts) {
    if (attempt.verified === true && attempt.reliable && attempt.comfort === 'comfortable' && Number.isInteger(attempt.midi)) {
      counts.set(attempt.midi, (counts.get(attempt.midi) || 0) + 1);
    }
  }
  const notes = [...counts.keys()].sort((a, b) => a - b);
  return {
    notes, repeated: notes.filter(note => counts.get(note) >= 2),
    highest: notes.at(-1) ?? null, first: notes[0] ?? null,
    unconfirmed: session.attempts.filter(attempt => !attempt.verified).length,
  };
}

export function addActivity(state, type, sessionId, now = new Date()) {
  const day = localDay(now);
  const alreadyRecorded = state.activities.some(a => a.type === type
    && (type === 'practice' ? a.sessionId === sessionId : a.day === day));
  if (alreadyRecorded) return state;
  const activity = { id: crypto.randomUUID(), type, day, createdAt: now.toISOString() };
  if (sessionId) activity.sessionId = sessionId;
  return { ...state, activities: [...state.activities, activity] };
}
