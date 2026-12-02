// 3·2·1 before something timed starts (the first piano round, recording in the app, singing along), so the singer
// has a moment after the tap. Shared by the browser views; pure apart from the wait it is given.

/** Shows `from` down to 1 a `step` apart; true when it got to the end, false when `alive()` turned false meanwhile. */
export async function countdown(show, { alive = () => true, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), from = 3, step = 1000 } = {}) {
  for (let n = from; n >= 1; n -= 1) {
    if (!alive()) return false;
    show(n);
    await wait(step);
  }
  return alive();
}
