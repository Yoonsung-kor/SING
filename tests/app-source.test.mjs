// Checks on the app's source text for rules a unit test cannot reach (app.js needs a browser to run).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');

test('every API call goes through the one client (invite code, device id, limits)', () => {
  assert.doesNotMatch(app, /fetch\(\s*['"`]\/api/);
  assert.match(app, /api\.request\(/);
});

test('the karaoke analysis path never sends or stores the recording', async () => {
  const { existsSync } = await import('node:fs');
  for (const name of ['melody-tracker.js', 'resample.js', 'karaoke-analysis.js', 'analysis-worker.js', 'pcm-worklet.js', 'karaoke-recorder.js', 'karaoke-file.js', 'analysis-client.js']) {
    const file = new URL(`../src/${name}`, import.meta.url);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const word of ['fetch', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'indexedDB', 'localStorage']) assert.ok(!text.includes(word), `${name} mentions ${word}`);
  }
  assert.ok(existsSync(new URL('../src/karaoke-analysis.js', import.meta.url)), 'the analysis exists');
});

test('the karaoke recording is never saved: it never reaches persist() or the store', () => {
  const calls = app.split('\n').filter(line => /persist\(|store\./.test(line));
  assert.ok(calls.length > 5);
  for (const line of calls) assert.ok(!/karaokeTake|karaokeRecorder|decoded/.test(line), line.trim());
});

test('recording in the app stops when the screen is left', () => {
  assert.match(app, /document\.hidden && karaokeRecorder/);
  // Leaving the song screen or the page lets go of the microphone.
  assert.match(app.slice(app.indexOf('function stopSongPlayer'), app.indexOf('function dropSinging')), /discardKaraokeRecording\(\)/);
  assert.match(app, /addEventListener\('pagehide'[^\n]*discardKaraokeRecording\(\)/);
});

test('the invite field goes through inviteFromInput, so a pasted link works too', () => {
  const submit = app.slice(app.indexOf('async function submitInvite'), app.indexOf('async function resumeOrCreate'));
  assert.match(submit, /inviteFromInput\(new FormData\(form\)\.get\('code'\)\)/);
  assert.doesNotMatch(submit, /\{8,64\}/, 'no second copy of the code rule');
});

test('the karaoke file input lives outside the redrawn page, so a redraw while the picker is open cannot lose the file', () => {
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const input = index.indexOf('<input class="file-input" type="file" id="karaoke-file" accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.3gp"');
  assert.ok(input > 0, 'index.html has the input');
  assert.ok(input > index.indexOf('<div id="app">') && input > index.indexOf('</div>', index.indexOf('<div id="app">')), 'after the app element');
  assert.match(app, /document\.querySelector\('#karaoke-file'\)\?\.addEventListener\('change'/);
  const from = app.indexOf("root.addEventListener('change'");
  const rootChange = app.slice(from, app.indexOf('\n});', from));
  assert.doesNotMatch(rootChange, /karaoke-file/);
});

// docs/superpowers/ holds private notes (git-ignored): public docs must not link into it.
const privateLinks = text => [...text.matchAll(/\]\((?:\.\.\/|\.\/)?(?:docs\/)?superpowers\/[^)]*\)/g)].map(match => match[0]);

test('public docs do not link to the private notes', () => {
  for (const name of ['README.md', 'docs/ai-plan.md', 'docs/architecture.md', 'docs/ui-flows.md', 'docs/roadmap.md', 'docs/deploy.md']) {
    assert.deepEqual(privateLinks(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')), [], name);
  }
});

test('the karaoke picture passes where it was tapped and plays the recording from that time', () => {
  assert.match(app, /\['media-seek', 'media-karaoke-graph'\]\.includes\(target\.dataset\.action\)/);
  assert.match(app, /action === 'media-karaoke-graph'\) return playKaraokeAt\(karaokeGraphTime\(Number\(id\), songUi\.karaoke\?\.result\?\.seconds\)/);
});

test('an iPhone sees the home-screen steps from the start, and the survey gets the phone\'s tag (never the number itself)', () => {
  assert.match(app, /let installHelp = platform\(navigator\.userAgent, \{ maxTouchPoints: navigator\.maxTouchPoints \}\) === 'ios' \? installHelpFor\('ios'\) : null;/);
  assert.match(app, /deviceTag\(api\.deviceId\(\)\)\.then\(tag => \{ surveyTag = tag; \}\)/);
  assert.match(app, /usageSummary\(demo && liveState \? liveState : state, surveyTag\)/);
});

test('the lyrics search: the form, the pick by number, the number reused, the words kept while redrawing', () => {
  assert.match(app, /event\.target\.id === 'lyrics-search-form'\) \{ event\.preventDefault\(\); return searchLyricsBy\(event\.target\); \}/);
  assert.match(app, /api\.request\(`\/api\/lyrics-search\?\$\{new URLSearchParams\(\{ q \}\)\}`\)/);
  assert.match(app, /readLyricsCandidates\(await response\.json\(\)\)/);
  assert.match(app, /action === 'media-lyrics-pick'\) return pickLyrics\(id\)/);
  // The picked record's number is saved with the sections and asked for again next time.
  assert.match(app, /withSections\(media, body, new Date\(\), candidate\.id\)/);
  assert.match(app, /const lyricsId = readMedia\(song\)\.sections\?\.lyricsId;/);
  assert.match(app, /matches\?\.\('#media-link, #media-pin-form input, #lyrics-q'\)/);
});

test('a drill in progress is never redrawn over; only the page notice changes', () => {
  const source = readFileSync('src/app.js', 'utf8');
  assert.match(source, /page === 'drill' && drillRunner\?\.running && document\.querySelector\('#drill-stage'\)/);
});

test('the climb exists before the speaking voice is listened to, so leaving or pain then ends the drill too', () => {
  const source = readFileSync('src/app.js', 'utf8');
  assert.match(source, /drillClimb = startClimb\(null, drillPattern\)[\s\S]{0,700}listenSpeech\(/);
  assert.ok(!source.includes('drillVoiceType'), 'the voice is heard, not chosen');
});

test('changing the top by hand from its card saves only the top, never the songs it came from again', () => {
  const source = readFileSync('src/app.js', 'utf8');
  assert.match(source, /action === 'voice-edit'[\s\S]{0,200}direct: true[\s\S]{0,200}navigate\('voice-manual'\)/);
  assert.match(source, /onboarding\.direct \|\| !onboarding\.picks\.length[\s\S]{0,200}commitManual/);
});

test('recording in the app is for everyone, and the three timed starts count 3-2-1 first', () => {
  const source = readFileSync('src/app.js', 'utf8');
  assert.ok(!source.includes('RECORD_IN_APP') && !source.includes('recordInApp'));
  assert.match(source, /async function startScale\(\)[\s\S]{0,2200}countdown\(/, 'before the first piano round');
  assert.match(source, /async function startKaraokeRecording\(\)[\s\S]{0,900}countdown\(/, 'before recording in the app');
  assert.match(source, /action === 'media-sing-start'[\s\S]{0,900}countdown\(/, 'before singing along');
});

test('a miss waits for the singer\'s choice, and ending the drill lets go of that wait', () => {
  const source = readFileSync('src/app.js', 'utf8');
  assert.match(source, /missChoice\(drillClimb\)/);
  assert.match(source, /async function finishDrill[\s\S]{0,300}drillChoice\?\.\('stop'\)/);
  assert.match(source, /action === 'drill-retry'/);
  assert.match(source, /action === 'drill-manual'/);
  assert.match(source, /action === 'top-manual'/);
});

test('leaving the drill screen, hiding the page or closing it ends the drill as left', () => {
  const source = readFileSync('src/app.js', 'utf8');
  assert.match(source, /visibilitychange[\s\S]{0,200}finishDrill\('left'\)/);
  assert.match(source, /function navigate[\s\S]{0,400}finishDrill\('left'\)/);
  assert.match(source, /pagehide[\s\S]{0,200}finishDrill\('left'\)/);
});

test('the humming lesson is gone: no humming actions, payloads or prompts remain', () => {
  const gone = {
    'src/app.js': ['resumeOrCreate', 'feedback-humming', 'hummingPayload', "'record-practice'", 'saveDraft', 'keep-audio'],
    'scripts/ai.mjs': ['HUMMING', 'fetchPracticeFeedback'],
    'src/practice-feedback.js': ['hummingPayload', "kind !== 'humming'", 'cleanFeedback'],
    'src/audio.js': ['record(', 'HumBank', 'MediaRecorder'],
    'src/playlist-views.js': ['연습 측정값', '허밍'],
  };
  for (const [file, words] of Object.entries(gone)) {
    const source = readFileSync(file, 'utf8');
    for (const word of words) assert.ok(!source.includes(word), `${file}: ${word}`);
  }
});
