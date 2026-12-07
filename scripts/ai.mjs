// OpenAI Responses API client. Runs only on the server: the key never reaches the browser.
const ENDPOINT = 'https://api.openai.com/v1/responses';
// Measured 2026-11-02 with gpt-5.5: default reasoning took 40-55 s, low took 16 s with the same quality.
const REASONING = { effort: 'low' };
const TIMEOUT_MS = 60000;

export class AiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AiError';
    this.code = code;
  }
}

const nullable = type => ({ anyOf: [{ type }, { type: 'null' }] });
const VOCAL_SCHEMA = { anyOf: [{ type: 'string', enum: ['male', 'female', 'mixed'] }, { type: 'null' }] };
const SONG_RANGE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['found', 'chestHighest', 'falsettoHighest', 'lowest', 'sourceUrl', 'sourceQuote', 'vocal'],
  properties: { found: { type: 'boolean' }, chestHighest: nullable('string'), falsettoHighest: nullable('string'), lowest: nullable('string'), sourceUrl: nullable('string'), sourceQuote: nullable('string'), vocal: VOCAL_SCHEMA },
};
const CLAIM_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['chestHighest', 'falsettoHighest', 'lowest', 'sourceUrl', 'sourceQuote'],
  properties: { chestHighest: nullable('string'), falsettoHighest: nullable('string'), lowest: nullable('string'), sourceUrl: nullable('string'), sourceQuote: nullable('string') },
};
const RECOMMENDATION_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['intent', 'items'],
  properties: {
    intent: { type: 'string', enum: ['comfortable', 'challenge', 'any'] },
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['title', 'artist', 'reason', 'songUrl', 'highest', 'vocal', 'moment'],
        properties: { title: { type: 'string' }, artist: { type: 'string' }, reason: { type: 'string' }, songUrl: { type: 'string' }, highest: { anyOf: [CLAIM_SCHEMA, { type: 'null' }] }, vocal: VOCAL_SCHEMA, moment: { type: 'boolean' } },
      },
    },
  },
};

// Shared by the per-song lookup and the recommendation request. It names no preferred site on purpose.
export const HIGHEST_RULES = [
  '- 웹 검색으로 원곡 보컬의 최고음이 글자로 적힌 페이지를 찾는다. 어느 사이트든 된다. 라이브나 편곡이 아니라 원곡 기준이어야 한다.',
  '- sourceUrl에는 그 페이지의 https 주소를, sourceQuote에는 페이지에서 최고음이 적힌 부분을 고치지 말고 그대로 120자 이내로 복사한다.',
  '- 음은 과학적 음이름(가온 도 = C4, A4 = 440Hz, 예: F#5)으로 바꿔 적는다. 한국 가요식 \'n옥타브\' 표기는 과학적 표기보다 옥타브 번호가 2 작다(2옥타브 라 = A4, 3옥타브 도 = C5).',
  '- 일본식 표기는 옥타브 이름이 A에서 바뀐다: hiA = A4(440Hz), hiC = C5, mid2G# = G#4, mid2A = A3.',
  '- 진성과 가성이 나뉘어 적혀 있으면 chestHighest와 falsettoHighest에 각각 넣는다. 구분 없이 하나만 적혀 있으면 chestHighest에 넣고 falsettoHighest는 null로 둔다.',
  '- 같은 페이지에 최저음이 적혀 있으면 lowest에 넣고, 없으면 null로 둔다.',
  '- vocal은 원곡 보컬이 남성이면 male, 여성이면 female, 듀엣이나 혼성이면 mixed, 모르면 null이다.',
  '- 숫자나 음을 추측하지 않는다. 표기를 확신할 수 없으면 찾지 못한 것으로 둔다.',
];

export const RECOMMEND_INSTRUCTIONS = [
  '너는 한국 노래방에서 부를 곡을 고르는 도우미다.',
  '입력은 JSON이다. playlistName은 사용자가 붙인 플레이리스트 이름, songs는 그 리스트에 담긴 곡이다(keyOffset은 사용자의 노래방 키 반음 수, highestMidi는 원곡 진성 최고음의 MIDI 번호, fromAi는 예전에 AI 추천으로 담은 곡). exclude는 사용자가 이미 담은 모든 곡, rejected는 사용자가 "별로예요"를 누른 곡이다.',
  'voice가 있으면 voice.comfortableHigh는 사용자가 편하게 내는 진성 최고음(과학적 음이름), voice.voiceType은 주로 부르는 키(male은 남자 키, female은 여자 키)다.',
  'when이 있으면 사용자가 추천을 받는 지금의 계절(season: spring 봄, summer 여름, autumn 가을, winter 겨울)과 시간대(timeOfDay: morning 아침, afternoon 낮, evening 저녁, night 밤)다. 휴대폰 시계로 정한 값이다.',
  '규칙:',
  '1. intent를 정한다. 리스트 이름과 담긴 곡을 보고 편하게 부르는 곡이면 comfortable, 도전할 곡이면 challenge, 친구들과 신나게 부르는 곡처럼 음역이 중요하지 않으면 any다.',
  '2. 이 리스트에 어울리는 곡 8개를 고른다. voice가 있으면 intent에 맞춰 고른다: challenge는 원곡 최고음이 comfortableHigh보다 반음 1~3개 높은 곡, comfortable은 comfortableHigh 이하인 곡이다. 남자 키 사용자가 여자 곡을 부르면 한 옥타브 아래로 부른다고 본다.',
  '   한 가수당 1곡까지만 고른다. 리스트에 이미 담긴 가수의 곡은 8개 중 2개까지만 고른다.',
  '   when이 있으면 8개 중 3개는 그 계절이나 시간대에 노래방에서 부르기 좋은 곡으로 고르고 moment를 true로 둔다(예: 겨울이면 겨울 노래, 밤이면 잔잔한 곡). 이 곡도 리스트 분위기와 voice 규칙을 지킨다. 나머지 곡과 when이 없을 때는 moment가 false다.',
  '3. 웹 검색으로 곡이 실제로 있는지 확인하고, 그 곡을 보여 주는 https 페이지 주소를 songUrl에 넣는다. 확인하지 못한 곡은 넣지 않는다.',
  '4. exclude와 rejected에 있는 곡은 고르지 않는다.',
  '5. reason은 한국어 한 문장, 80자 이내로 쓰고, 담긴 곡과의 공통점을 말한다. moment가 true인 곡은 계절이나 시간대와 어울리는 점을 말해도 된다.',
  '6. 곡마다 highest에 원곡 최고음 정보를 아래 규칙대로 넣는다. 찾지 못하면 highest는 null이다.',
  ...HIGHEST_RULES,
  '7. 사용자의 목소리나 실력을 평가하는 말은 쓰지 않는다.',
].join('\n');

export const SONG_RANGE_INSTRUCTIONS = [
  '너는 노래의 원곡 보컬 최고음을 찾는 도우미다. 입력은 JSON으로 곡 제목(title)과 가수(artist)다.',
  ...HIGHEST_RULES,
  '- 찾았으면 found는 true, 찾지 못했으면 found는 false로 두고 나머지는 모두 null로 둔다.',
].join('\n');

function redact(text, apiKey) {
  return String(text).split(apiKey).join('[key]').replace(/sk-[\w*-]+/g, '[key]');
}

async function requestJson({ apiKey, model, fetchImpl, timeoutMs, instructions, input, schemaName, schema, webSearch = true }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let body;
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, instructions, input, ...(webSearch ? { tools: [{ type: 'web_search' }] } : {}), reasoning: REASONING, text: { format: { type: 'json_schema', name: schemaName, strict: true, schema } } }),
      signal: controller.signal,
    });
    body = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = typeof body?.error?.message === 'string' ? `: ${body.error.message.slice(0, 200)}` : '';
      throw new AiError('upstream', redact(`OpenAI ${response.status}${detail}`, apiKey));
    }
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (controller.signal.aborted) throw new AiError('timeout', 'OpenAI 응답 시간이 지났어요.');
    throw new AiError('upstream', 'OpenAI에 연결하지 못했어요.');
  } finally {
    clearTimeout(timer);
  }
  const text = (Array.isArray(body?.output) ? body.output : [])
    .filter(item => item?.type === 'message')
    .flatMap(item => Array.isArray(item.content) ? item.content : [])
    .filter(part => part?.type === 'output_text')
    .map(part => part.text).join('');
  try { return JSON.parse(text); }
  catch { throw new AiError('format', 'AI 응답 형식이 올바르지 않아요.'); }
}

export function fetchRecommendations(request, { apiKey, model, fetchImpl = fetch, timeoutMs = TIMEOUT_MS }) {
  return requestJson({ apiKey, model, fetchImpl, timeoutMs, instructions: RECOMMEND_INSTRUCTIONS, input: JSON.stringify(request), schemaName: 'recommendations', schema: RECOMMENDATION_SCHEMA });
}

export function fetchSongRange({ title, artist }, { apiKey, model, fetchImpl = fetch, timeoutMs = TIMEOUT_MS }) {
  return requestJson({ apiKey, model, fetchImpl, timeoutMs, instructions: SONG_RANGE_INSTRUCTIONS, input: JSON.stringify({ title, artist }), schemaName: 'song_range', schema: SONG_RANGE_SCHEMA });
}

// The report's spots: the app found them and has its own sentence for each; the model only rephrases (no web search).
const SPOT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['items'],
  properties: { items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'text'], properties: { id: { type: 'string' }, text: { type: 'string' } } } } },
};
export const SPOT_INSTRUCTIONS = `너는 친절한 보컬 코치다. 앱이 노래에서 찾은 자리마다 무슨 자리였는지 한국어 한 문장으로 말해 준다.
- 입력의 items마다 id와 text를 하나씩 돌려준다. 받은 id를 빠짐없이, 받은 id만 쓴다.
- text는 80자 이내 한 문장이다. 입력에 있는 사실만 말한다: section(구간 이름), from·to(음 이름), over(편한 최고음보다 높은 반음 수), repeated(두 번 다 그랬음).
- kind의 뜻: leap(from에서 to까지 한 번에 크게 올라가는 자리), high-hold(높은 음 to를 길게 내는 자리), over(편한 최고음보다 높은 to까지 올라간 자리).
- outcome의 뜻: kept(그 음을 끝까지 지킴), sag(그 음이 끝으로 갈수록 내려옴. 얼마나 내려왔는지는 말하지 않는다), ask(소리가 잠깐 끊김. 단정하지 말고 "소리가 뒤집힌 느낌이 있었나요?"처럼 물음으로 끝낸다), null(어떻게 넘겼는지 모름. 어떤 자리인지만 말한다).
- 물음표는 outcome이 ask일 때만 쓴다.
- 음 이름은 받은 그대로 쓴다(예: 2옥 라). 다른 음 이름, 시간, 가사, 숫자를 지어내지 않는다. 따옴표를 쓰지 않는다.
- 연습 방법이나 조언은 쓰지 않는다(앱이 따로 보여 준다). 실력을 평가하거나 깎아내리는 말은 쓰지 않는다.`;

export function fetchSpotWords(payload, { apiKey, model, fetchImpl = fetch, timeoutMs = 30000 }) {
  return requestJson({ apiKey, model, fetchImpl, timeoutMs, webSearch: false, instructions: SPOT_INSTRUCTIONS, input: JSON.stringify(payload), schemaName: 'spot_words', schema: SPOT_SCHEMA });
}
