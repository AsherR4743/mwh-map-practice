const $ = id => document.getElementById(id);
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} } };
const ALL = MWH_CARDS.filter(c => MWH_BLANKS[c.f] && MWH_FALSE[c.f]);
const DECKS = [['Everything', () => true], ['All people', c => c.k === 'People'], ['All terms', c => c.k === 'Terms'], ['Key dates', c => c.k === 'Dates'],
  ...['I', 'II', 'III', 'IV'].map(u => [`Unit ${u}`, c => c.u === u])];
$('deck').innerHTML = DECKS.map((d, i) => `<option value="${i}">${d[0]} (${ALL.filter(d[1]).length})</option>`).join('');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]] } return a };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const LENGTH = 20;     // right answers to finish, without boosts
const PENALTY = 1500;  // ms stopped after a miss
const PACE = { easy: [150, 170, 195], medium: [100, 118, 138], hard: [66, 78, 92] }; // seconds each rival needs to finish
const RIDERS = [['You', '#ffd43b'], ['Napoleon', '#ff6b6b'], ['Magellan', '#4dd4ff'], ['Catherine', '#c79bff']];

const bike = color => `<svg viewBox="0 0 66 46"><g fill="none" stroke="#e9edf3" stroke-width="2.5">${[14, 52].map(x => `<g class="wheel"><circle cx="${x}" cy="33" r="11"/><path stroke-width="1.2" d="M${x - 11} 33h22M${x} 22v22"/></g>`).join('')}</g>
<path d="M14 33 24 19H45L32 33H14M24 19l8 14M52 33 44 14h5M20 18h8" fill="none" stroke="${color}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M25 16 36 6l9 9M25 16l9 7-2 9" fill="none" stroke="${color}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="40" cy="1" r="5.5" fill="${color}"/></svg>`;
$('track').innerHTML = RIDERS.map(([n, c], i) => `<div class="lane${i ? '' : ' me'}"><span class="name">${n}</span><div class="bike">${bike(c)}</div></div>`).join('') + '<div id="flag"></div>';
const lanes = [...document.querySelectorAll('.lane')].map(el => ({ el, bike: el.querySelector('.bike'), wheels: el.querySelectorAll('.wheel') }));

let riders = [], deck = [], now = null, mode = 'idle', time = 0, last = 0, pauseLeft = 0, streak = 0, right = 0, total = 0, missed = new Map(), count = 0, boost = 0;
const screen = id => ['home', 'game', 'end'].forEach(s => $(s).hidden = s !== id);
const bestKey = () => `mwh-race-best-${$('deck').value}-${$('level').value}`;
const clock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const ordinal = n => ['1st', '2nd', '3rd', '4th'][n - 1];
const place = () => 1 + riders.slice(1).filter(r => r.done ? r.done < (riders[0].done || Infinity) : r.pos > riders[0].pos).length;
function showBest() { const b = store.get(bestKey()); $('best').textContent = b ? `Your best time with these settings: ${clock(+b)}` : '' }

function nextQuestion() {
  if (!deck.length) {
    deck = shuffle(ALL.filter(DECKS[$('deck').value][1]));
    if (now && deck.length > 1 && deck[deck.length - 1] === now.c) deck.unshift(deck.pop());
  }
  const c = deck.pop(), [s, answer] = MWH_BLANKS[c.f], isTrue = Math.random() < .5;
  const wrong = MWH_FALSE[c.f][Math.random() * MWH_FALSE[c.f].length | 0];
  const fill = a => s.replace('___', () => a).replace(/ ([.,:])/g, '$1').replace(/^./, x => x.toUpperCase());
  now = { c, isTrue, truth: fill(answer), text: isTrue ? fill(answer) : wrong[0] === '=' ? wrong.slice(1) : fill(wrong) };
  $('q').className = ''; $('q').textContent = now.text;
  lock(false);
}
const lock = on => { $('t').disabled = $('f').disabled = on };

function start() {
  riders = RIDERS.map((_, i) => ({ pos: 0, shown: 0, done: 0, pace: i ? PACE[$('level').value][i - 1] * (.94 + Math.random() * .12) : 0, phase: Math.random() * 6 }));
  if (riders.length) { const p = shuffle(riders.slice(1).map(r => r.pace)); riders.slice(1).forEach((r, i) => r.pace = p[i]) }
  deck = []; now = null; time = streak = right = total = pauseLeft = boost = 0; missed = new Map(); count = 3;
  screen('game'); lock(true); mode = 'count';
  $('q').className = 'count'; $('q').textContent = 3;
  draw(0); last = performance.now(); requestAnimationFrame(frame);
  $('track').scrollIntoView({ block: 'nearest' });
}
function answer(saidTrue) {
  if (mode !== 'race') return;
  total++;
  const me = riders[0];
  if (saidTrue === now.isTrue) {
    right++; streak++; me.pos++;
    if (streak % 5 === 0) { me.pos++; boost = 900 }
    if (me.pos >= LENGTH) { me.pos = LENGTH; me.done = time; return finish() }
    nextQuestion();
  } else {
    streak = 0; me.pos = Math.max(0, me.pos - 1); missed.set(now.c.f, now.truth);
    mode = 'stopped'; pauseLeft = PENALTY; lock(true);
    $('q').className = 'bad';
    $('q').innerHTML = `<span>${now.isTrue ? 'That was true' : 'That was false'}</span><small>${now.truth}</small>`;
  }
}
function frame(t) {
  if (mode === 'idle') return;
  const dt = Math.min(t - last, 100); last = t; // leaving the tab pauses the race
  if (mode === 'count') {
    count -= dt / 1000;
    if (count <= 0) { mode = 'race'; nextQuestion() } else $('q').textContent = Math.ceil(count);
  } else {
    time += dt / 1000; boost -= dt;
    for (const r of riders.slice(1)) {
      if (r.done) continue;
      r.pos += dt / 1000 * LENGTH / r.pace * (1 + .45 * Math.sin(time / 3 + r.phase)); // speeds up and slows down
      if (r.pos >= LENGTH) { r.pos = LENGTH; r.done = time }
    }
    if (mode === 'stopped' && (pauseLeft -= dt) <= 0) { mode = 'race'; nextQuestion() }
  }
  draw(dt); requestAnimationFrame(frame);
}
function draw(dt) {
  const room = $('track').clientWidth - 66 - 30;
  riders.forEach((r, i) => {
    const before = r.shown;
    r.shown += (r.pos - r.shown) * (calm || !dt ? 1 : 1 - Math.exp(-dt / 160));
    lanes[i].bike.style.transform = `translateX(${r.shown / LENGTH * room}px)`;
    r.spin = (r.spin || 0) + (r.shown - before) / LENGTH * room * 5;
    if (!calm) lanes[i].wheels.forEach(w => w.style.transform = `rotate(${r.spin}deg)`);
  });
  lanes[0].el.classList.toggle('oops', mode === 'stopped'); lanes[0].el.classList.toggle('boost', boost > 0);
  $('place').textContent = mode === 'count' ? 'Get ready' : `${ordinal(place())} place`;
  $('streak').textContent = boost > 0 ? 'Boost!' : streak > 1 ? `${streak} in a row` : '';
  $('clock').textContent = clock(time);
}
function finish() {
  mode = 'idle'; screen('end');
  const p = place(), best = +store.get(bestKey()) || Infinity, record = time < best;
  if (record) store.set(bestKey(), time);
  $('result').textContent = p === 1 ? 'You won the race!' : `You finished ${ordinal(p)}`;
  $('sum').textContent = `Time: ${clock(time)}${record ? ', your best yet' : ` (best ${clock(best)})`}. ${right} of ${total} right, ${Math.round(right / time * 60)} right answers a minute.`;
  $('mh').hidden = !missed.size;
  $('miss').innerHTML = [...missed.values()].map(s => `<li>${s}</li>`).join('');
  $('again').focus({ preventScroll: true });
}

$('t').onclick = () => answer(true);
$('f').onclick = () => answer(false);
addEventListener('keydown', e => {
  if (mode === 'idle' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 't' || k === 'arrowleft') { e.preventDefault(); answer(true) }
  if (k === 'f' || k === 'arrowright') { e.preventDefault(); answer(false) }
});
$('start').onclick = $('again').onclick = start;
$('back').onclick = () => { screen('home'); showBest() };
for (const id of ['deck', 'level']) {
  const v = store.get(`mwh-race-${id}`);
  if (v && [...$(id).options].some(o => o.value === v)) $(id).value = v;
  $(id).onchange = () => { store.set(`mwh-race-${id}`, $(id).value); showBest() };
}
showBest();
