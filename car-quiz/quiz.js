import Anthropic from './vendor/anthropic-sdk.js';

const $ = id => document.getElementById(id);
const CARDS = MWH_CARDS;
const KEY = 'mwh-claude-key';
const store = {
  get: k => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); return true } catch { return false } },
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

/* ---------- decks ---------- */
const DECKS = [['Everything', () => true], ['All people', c => c.k === 'People'], ['All terms', c => c.k === 'Terms'], ['Key dates', c => c.k === 'Dates']];
for (const u of ['I', 'II', 'III', 'IV']) DECKS.push([`Unit ${u}`, c => c.u === u]);
$('deck').innerHTML = DECKS.map((d, i) => `<option value="${i}">${d[0]} (${CARDS.filter(d[1]).length})</option>`).join('');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]] } return a };

function question(c) {
  if (c.k === 'Dates') return `What was the date of this event: ${c.f}?`;
  if (c.k === 'People') return `${/&| and /.test(c.f) ? 'Who were' : 'Who was'} ${c.f}?`;
  return `Explain this term: ${c.f}.`;
}
const answer = c => c.b.join('. ');
// Roman numerals and slashes are read badly by speech engines.
const ORD = { I: 'the first', II: 'the second', III: 'the third', IV: 'the fourth', VIII: 'the eighth', XIV: 'the fourteenth', XVI: 'the sixteenth' };
const speakable = t => t
  .replace(/\s*\((?:4th|14th|16th)\)/g, '')
  .replace(/\b(James|Charles|Mary|Elizabeth|Afonso|Henry|Louis|Peter|John) (XIV|XVI|VIII|IV|III|II|I)\b(?!['’]m)/g, (_, n, r) => `${n} ${ORD[r]}`)
  .replace(/(\d{4})-(\d{4})/g, '$1 to $2').replace(/\bv\. /g, 'versus ').replace(/ & /g, ' and ').replace(/ \+ /g, ' and ').replace(/\//g, ' or ');

/* ---------- run state ---------- */
let run = 0;                 // changes on every start/stop; old loops see it and end
const live = id => id === run;
let right = 0, missed = 0, wake = null, cancelListen = null, request = null;

function show(state, big, sub = '') { $('go').dataset.s = state; $('big').textContent = big; $('sub').textContent = sub }
function score() { $('score').textContent = right + missed ? `${right} right, ${missed} to review` : '' }

/* ---------- voice out ---------- */
let utter; // a live reference stops browsers dropping the utterance mid-sentence
async function say(text, id) {
  if (!live(id)) return;
  show('speaking', 'Talking', 'Tap to stop');
  // Short pieces: some browsers cut off long speech.
  for (const part of speakable(text).match(/[^.!?]+[.!?]*["”]?\s*/g) || []) {
    if (!live(id)) return;
    if (!part.trim()) continue;
    await new Promise(done => {
      utter = new SpeechSynthesisUtterance(part.trim());
      utter.lang = 'en-US';
      const guard = setTimeout(done, 4000 + part.length * 130); // in case "end" never fires
      utter.onend = utter.onerror = () => { clearTimeout(guard); done() };
      speechSynthesis.speak(utter);
    });
  }
}

/* ---------- voice in ---------- */
// Resolves { text } or { error }. Ends after a pause in speech, or after `wait` ms of silence.
function listen(id, wait = 11000, pause = 2200, hint = 'Say your answer') {
  return new Promise(resolve => {
    if (!live(id)) return resolve({ text: '' });
    show('listening', 'Listening', hint);
    const rec = new Recognition();
    let text = '', timer, over = false;
    const finish = error => {
      if (over) return; over = true;
      clearTimeout(timer); cancelListen = null;
      try { rec.abort() } catch {}
      resolve({ text: text.trim(), error });
    };
    const arm = ms => { clearTimeout(timer); timer = setTimeout(finish, ms) };
    rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true;
    rec.onresult = e => {
      text = Array.from(e.results, r => r[0].transcript).join(' ');
      $('said').textContent = `You: ${text}`;
      arm(pause);
    };
    rec.onerror = e => { if (e.error !== 'no-speech' && e.error !== 'aborted') finish(e.error) };
    rec.onend = () => finish();
    cancelListen = finish;
    arm(wait);
    try { rec.start() } catch { finish('start-failed') }
  });
}

/* ---------- Claude ---------- */
const SYSTEM = `You are a friendly study partner quizzing a high school student out loud in a car for a Modern World History exam. The app asks the questions. You judge each reply and say a short response that will be read aloud.

You get one flash card at a time, then the student's replies. Replies come from speech recognition, so expect misheard names and missing punctuation ("hobbs", "loose the sixteenth", "lazy fair"). Judge the meaning, never the spelling.

Grade against the card's notes, which are what the class uses. Accept other historically accurate facts too. The student does not need every detail: the main idea that identifies the person or term is enough. For a date card, the year must be right.

Pick one action:
- "correct": they have the main idea. Confirm it and, if useful, add one detail they left out.
- "wrong": they are wrong, or said they don't know or give up. Give the right answer simply.
- "stay": remain on this card. Use it when they ask for a hint, ask a question, or gave a vague or half answer worth one follow-up. Help without giving the answer away, then ask them to try again. After one follow-up on a vague answer, decide correct or wrong.
- "skip": they want to move on without answering.
- "stop": they want to end the quiz.

"say" is spoken, so use plain words, one or two short sentences, under 35 words, no lists, symbols or emoji. Do not ask the next question; the app does that.`;

const FORMAT = {
  type: 'json_schema',
  schema: {
    type: 'object', additionalProperties: false, required: ['action', 'say'],
    properties: { action: { type: 'string', enum: ['correct', 'wrong', 'stay', 'skip', 'stop'] }, say: { type: 'string' } },
  },
};

async function judge(client, messages) {
  request = new AbortController();
  const res = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: FORMAT }, // low: short spoken replies need to be quick
    system: SYSTEM,
    messages,
  }, { signal: request.signal });
  if (res.stop_reason !== 'end_turn') throw new Error(`stopped: ${res.stop_reason}`);
  const out = JSON.parse(res.content.filter(b => b.type === 'text').map(b => b.text).join(''));
  if (!FORMAT.schema.properties.action.enum.includes(out.action) || typeof out.say !== 'string') throw new Error('unexpected reply');
  return { ...out, content: res.content };
}

/* ---------- voice commands, handled here so they work without signal ---------- */
const plain = t => t.toLowerCase().replace(/[^a-z ]/g, '').trim();
const STOP = /^(stop|stop the quiz|end the quiz|quit)$/;
const REPEAT = /^(repeat|repeat that|say that again|repeat the question|repeat the answer)$/;
const SKIP = /^(skip|next|next question|skip it|skip this one)$/;
// Misses are checked first, so "I didn't get it right" counts as a miss.
const MISSED = /\b(missed|miss|mist|wrong|incorrect|no|nope|not|didnt|dont)\b/;
const GOT = /\b(got|correct|right|yes|yeah|yep|i did)\b/;

async function micBlocked(error, id) {
  if (error !== 'not-allowed' && error !== 'service-not-allowed') return false;
  $('reply').textContent = 'The microphone is blocked. Allow it for this site in your browser settings, then press start.';
  await say('I can’t use the microphone. Allow it in your browser settings, then press start.', id);
  return true;
}

/* ---------- no key: read the answer, then the student marks it ---------- */
async function selfMark(c, id) {
  $('reply').textContent = answer(c);
  await say(`The answer is: ${answer(c)}`, id);
  await say('Got it, or missed it?', id);
  for (let tries = 0; live(id) && tries < 2; tries++) {
    const { text, error } = await listen(id, 8000, 1200, 'Say “got it” or “missed it”');
    if (!live(id) || await micBlocked(error, id)) return 'stop';
    const cmd = plain(text);
    if (STOP.test(cmd)) return 'stop';
    if (SKIP.test(cmd)) return 'skip';
    if (REPEAT.test(cmd)) { await say(`${answer(c)}. Got it, or missed it?`, id); tries--; continue }
    if (MISSED.test(cmd)) { await say('Okay, we’ll come back to it.', id); return 'wrong' }
    if (GOT.test(cmd)) { await say('Nice.', id); return 'correct' }
    if (!tries) await say('Say got it, or missed it.', id);
  }
  return 'skip'; // never clearly marked, so it isn't scored
}

/* ---------- one card; returns 'correct' | 'wrong' | 'skip' | 'silent' | 'stop' ---------- */
async function askCard(c, id, client) {
  const q = question(c);
  $('q').textContent = q; $('said').textContent = ''; $('reply').textContent = '';
  await say(q, id);

  if (!Recognition) { // can't listen: think, then hear the answer
    if (live(id)) show('listening', 'Think', 'The answer is coming');
    for (let i = 0; i < 14 && live(id); i++) await sleep(500);
    $('reply').textContent = answer(c);
    await say(answer(c), id);
    for (let i = 0; i < 3 && live(id); i++) await sleep(500);
    return 'skip';
  }

  const intro = `Card (${c.k === 'Dates' ? 'date of an event' : c.k === 'People' ? 'person' : 'term'}): ${c.f}\nClass notes: ${c.b.join('; ')}\nThe app asked: "${q}"\n\nStudent: `;
  const messages = [];
  let quiet = 0;
  while (live(id)) {
    const { text, error } = await listen(id);
    if (!live(id)) return 'stop';
    if (await micBlocked(error, id)) return 'stop';
    if (!text) {
      if (++quiet === 1) { await say(`Take your time. You can also say ${client ? 'hint, or skip' : 'I don’t know, or skip'}.`, id); continue }
      $('reply').textContent = answer(c);
      await say(`Here’s the answer. ${answer(c)}`, id);
      return 'silent';
    }
    quiet = 0;
    const cmd = plain(text);
    if (STOP.test(cmd)) return 'stop';
    if (REPEAT.test(cmd)) { await say(q, id); continue }
    if (SKIP.test(cmd)) return 'skip';
    if (!client) return selfMark(c, id);

    show('thinking', 'Checking', '');
    messages.push({ role: 'user', content: (messages.length ? '' : intro) + text });
    let out;
    try { out = await judge(client, messages) }
    catch (e) {
      if (!live(id)) return 'stop';
      let fatal = '';
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) fatal = 'Claude didn’t accept your API key. Check it in the settings, then press start.';
      else if (e instanceof Anthropic.BadRequestError) fatal = /credit balance/i.test(e.message) ? 'Your Claude account is out of credits. Add some, then press start.' : 'Claude couldn’t handle that request, so I’m stopping the quiz.';
      if (fatal) { $('reply').textContent = fatal; await say(fatal, id); return 'stop' }
      $('reply').textContent = answer(c);
      await say(`I couldn’t reach Claude, so I can’t grade that one. The answer is: ${answer(c)}`, id);
      return 'skip';
    }
    if (!live(id)) return 'stop';
    messages.push({ role: 'assistant', content: out.content });
    $('reply').textContent = out.say;
    await say(out.say, id);
    if (out.action !== 'stay') return out.action;
  }
  return 'stop';
}

async function start() {
  const id = ++run;
  right = missed = 0; score();
  speechSynthesis.cancel();
  const key = store.get(KEY);
  // Runs in the student's own browser with their own key, so there is no server to hide it behind.
  const client = key && Recognition ? new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, timeout: 20000, maxRetries: 1 }) : null;
  keepAwake();
  const queue = shuffle(CARDS.filter(DECKS[+$('deck').value][1]));
  await say(client ? 'Okay, let’s study. Answer out loud after each question.' : Recognition ? 'Okay, let’s study. Answer out loud, then I’ll read the answer and you tell me if you got it.' : 'Okay. I’ll read a question, give you time to think, then read the answer.', id);
  let silent = 0;
  while (live(id) && queue.length) {
    const c = queue.shift();
    const r = await askCard(c, id, client);
    if (!live(id)) return;
    if (r === 'stop') break;
    silent = r === 'silent' ? silent + 1 : 0;
    if (r === 'correct') right++;
    if (r === 'wrong' || r === 'silent') { if (!c.again) missed++; c.again = true; queue.splice(4, 0, c) } // comes back a few cards later
    score();
    if (silent >= 3) { await say('I haven’t heard you in a while, so I’ll stop here.', id); break }
  }
  if (!live(id)) return;
  if (right + missed) await say(`Nice work. You got ${right} right, with ${missed} to review.`, id);
  if (live(id)) stop();
}

function stop() {
  run++;
  CARDS.forEach(c => delete c.again);
  speechSynthesis.cancel();
  cancelListen?.(); request?.abort();
  wake?.release().catch(() => {}); wake = null;
  idle();
}
async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen') } catch {} }

/* ---------- page ---------- */
function idle() {
  const key = store.get(KEY);
  show('idle', 'Start', !Recognition ? 'This browser can’t listen, so I’ll read questions and answers' : key ? 'I’ll ask, you answer, Claude grades it' : 'I’ll ask, you answer out loud');
  $('kstate').textContent = key ? 'A key is saved in this browser.' : 'No key saved yet.';
  $('forget').disabled = !key;
}
$('go').onclick = () => $('go').dataset.s === 'idle' ? start() : stop();
$('deck').onchange = () => { store.set('mwh-car-deck', $('deck').value); if ($('go').dataset.s !== 'idle') stop() };
$('save').onclick = () => {
  const k = $('key').value.trim();
  if (!k) return;
  const ok = store.set(KEY, k); $('key').value = ''; idle();
  if (!ok) $('kstate').textContent = 'This browser blocked saving. Turn off private browsing and try again.';
};
$('forget').onclick = () => { store.set(KEY, null); idle() };
document.addEventListener('visibilitychange', () => { if (document.hidden && $('go').dataset.s !== 'idle') stop() });
const d = store.get('mwh-car-deck'); if (DECKS[d]) $('deck').value = d;
idle();
