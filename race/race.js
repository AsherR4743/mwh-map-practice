const $ = id => document.getElementById(id);
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} } };
const ALL = MWH_CARDS.filter(c => MWH_BLANKS[c.f] && MWH_FALSE[c.f]);
const DECKS = [['Everything', () => true], ['All people', c => c.k === 'People'], ['All terms', c => c.k === 'Terms'], ['Key dates', c => c.k === 'Dates'],
  ...['I', 'II', 'III', 'IV'].map(u => [`Unit ${u}`, c => c.u === u])];
$('deck').innerHTML = DECKS.map((d, i) => `<option value="${i}">${d[0]} (${ALL.filter(d[1]).length})</option>`).join('');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]] } return a };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const LENGTH = 1200;   // meters
const COAST = 4;       // meters a second with no right answers
const PUSH = 20;       // extra speed from a right answer. It fades with time constant FADE, so one answer is worth about 40 m
const FADE = 2;        // seconds
const PENALTY = 2000;  // ms without questions after a miss
const SCALE = 24;      // pixels per meter of road
const LEVELS = { easy: { speeds: [10.5, 12, 14], limit: 12 }, medium: { speeds: [15, 17, 19], limit: 8 }, hard: { speeds: [19, 21.5, 24], limit: 6 } };
const RIDERS = [['You', '#ffd43b'], ['Napoleon', '#ff6b6b'], ['Magellan', '#4dd4ff'], ['Catherine', '#c79bff']];

const bike = color => `<svg viewBox="0 0 66 46"><g fill="none" stroke="#e9edf3" stroke-width="2.5">${[14, 52].map(x => `<g class="wheel"><circle cx="${x}" cy="33" r="11"/><path stroke-width="1.2" d="M${x - 11} 33h22M${x} 22v22"/></g>`).join('')}</g>
<path d="M14 33 24 19H45L32 33H14M24 19l8 14M52 33 44 14h5M20 18h8" fill="none" stroke="${color}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M25 16 36 6l9 9M25 16l9 7-2 9" fill="none" stroke="${color}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="40" cy="1" r="5.5" fill="${color}"/></svg>`;
$('lanes').innerHTML = RIDERS.map(([n, c], i) => `<div class="lane${i ? '' : ' me'}"><span class="name"></span><div class="bike">${bike(c)}</div></div>`).join('') + '<div id="flag"></div>';
$('map').innerHTML = [...RIDERS].reverse().map(([, c]) => `<i style="background:${c}"></i>`).join('');
const dots = [...$('map').children].reverse();
const lanes = [...document.querySelectorAll('.lane')].map(el => ({ el, bike: el.querySelector('.bike'), name: el.querySelector('.name'), wheels: el.querySelectorAll('.wheel') }));

let riders = [], deck = [], now = null, mode = 'idle', time = 0, last = 0, pauseLeft = 0, limit = 0, left = 0, labels = 0, streak = 0, right = 0, total = 0, missed = new Map(), count = 0, boost = 0;
const screen = id => ['home', 'game', 'end'].forEach(s => $(s).hidden = s !== id);
const bestKey = () => `mwh-race2-best-${$('deck').value}-${$('level').value}`;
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
  const fill = a => s.replace('___', () => a).replace(/ ([.,:])/g, '$1').replace(/^./, x => x.toUpperCase());
  // Pairs are the trickier ones, so they come up more often. Their true halves are asked too.
  const pairs = MWH_FALSE[c.f].filter(Array.isArray), swaps = MWH_FALSE[c.f].filter(w => !Array.isArray(w));
  const from = pairs.length && (!swaps.length || Math.random() < .65) ? pairs : swaps.map(w => [fill(w), fill(answer)]);
  const [lie, truth] = from[Math.random() * from.length | 0];
  now = { c, isTrue, truth, text: isTrue ? truth : lie };
  left = limit;
  $('q').className = ''; $('say').textContent = now.text;
  lock(false);
}
const lock = on => { $('t').disabled = $('f').disabled = on };

function start() {
  const level = LEVELS[$('level').value], speeds = shuffle([...level.speeds]);
  riders = RIDERS.map((_, i) => ({ pos: 0, v: 0, push: 0, done: 0, spin: 0, speed: i ? speeds[i - 1] * (.97 + Math.random() * .06) : 0, phase: Math.random() * 6 }));
  limit = left = level.limit;
  deck = []; now = null; time = streak = right = total = pauseLeft = boost = labels = 0; missed = new Map(); count = 3;
  screen('game'); lock(true); mode = 'count';
  $('q').className = 'count'; $('say').textContent = 3;
  draw(0); last = performance.now(); requestAnimationFrame(frame);
  $('track').scrollIntoView({ block: 'nearest' });
}
function answer(saidTrue) { // null means time ran out
  if (mode !== 'race') return;
  total++;
  const me = riders[0];
  if (saidTrue === now.isTrue) {
    right++; streak++;
    me.push += PUSH * (1 + .1 * Math.min(streak - 1, 5)); // streaks push harder
    if (streak % 5 === 0) { me.push += PUSH / 2; boost = 1200 }
    nextQuestion();
  } else {
    streak = 0; me.push = 0; missed.set(now.c.f + now.truth, now.truth);
    mode = 'stopped'; pauseLeft = PENALTY; lock(true);
    $('q').className = 'bad';
    $('say').innerHTML = `<span>${saidTrue === null ? 'Too slow!' : now.isTrue ? 'That was true' : 'That was false'}</span><small>${now.truth}</small>`;
  }
}
function frame(t) {
  if (mode === 'idle') return;
  const dt = Math.max(0, Math.min(t - last, 100)), sec = dt / 1000; last = t; // leaving the tab pauses the race
  if (mode === 'count') {
    count -= sec;
    if (count <= 0) { mode = 'race'; nextQuestion() } else $('say').textContent = Math.ceil(count);
  } else {
    time += sec; boost -= dt;
    riders.forEach((r, i) => {
      const goal = i ? r.speed * (1 + .22 * Math.sin(time / 4 + r.phase)) : COAST + r.push;
      r.push *= Math.exp(-sec / FADE);
      r.v += (goal - r.v) * (1 - Math.exp(-sec / .35)); // speed changes smoothly
      r.pos += r.v * sec;
      if (!r.done && r.pos >= LENGTH) r.done = time - (r.pos - LENGTH) / r.v;
    });
    if (riders[0].done && mode !== 'over') { mode = 'over'; pauseLeft = 1300; lock(true); $('q').className = 'count'; $('say').textContent = 'Finish!' }
    if (mode === 'race' && (left -= sec) <= 0) answer(null);
    if (mode === 'stopped' && (pauseLeft -= dt) <= 0) { mode = 'race'; nextQuestion() }
    if (mode === 'over' && (pauseLeft -= dt) <= 0) return finish();
  }
  draw(dt); requestAnimationFrame(frame);
}
// The camera stays with you: the road moves, and other riders move by how far ahead or behind they are.
function draw(dt) {
  const me = riders[0], width = $('track').clientWidth, home = width * .36, road = me.pos * SCALE;
  const line = home + 66 + (LENGTH - me.pos) * SCALE; // finish line, at road scale
  $('flag').style.transform = `translateX(${Math.min(line, width + 40)}px)`;
  if (!calm) {
    $('lanes').style.setProperty('--road', `${-(road % 64)}px`);
    $('trees').style.backgroundPositionX = `${-((road * .45) % 420)}px`;
    $('hills').style.backgroundPositionX = `${-((road * .08) % 600)}px`;
  }
  labels -= dt;
  riders.forEach((r, i) => {
    const gap = r.pos - me.pos;
    // Big gaps are squeezed so everyone stays in view.
    let x = home + (gap > 0 ? width - home - 74 : home - 8) * Math.tanh(gap / 45);
    if (line < width && i) x = r.done ? Math.max(x, Math.min(line + 6, width - 70)) : Math.min(x, line - 68);
    lanes[i].bike.style.transform = `translateX(${x}px)`;
    dots[i].style.left = `${Math.min(1, r.pos / LENGTH) * 100}%`;
    r.spin += r.v * dt / 1000 * SCALE * 2;
    if (!calm) lanes[i].wheels.forEach(w => w.style.transform = `rotate(${r.spin}deg)`);
    if (labels <= 0) lanes[i].name.textContent = RIDERS[i][0] + (i ? r.done ? ' finished' : Math.abs(gap) < 1 ? '' : ` ${Math.abs(Math.round(gap))} m ${gap > 0 ? 'ahead' : 'behind'}` : ` ${Math.round(r.v * 2.237)} mph`);
  });
  if (labels <= 0) labels = 200;
  lanes[0].el.classList.toggle('oops', mode === 'stopped'); lanes[0].el.classList.toggle('boost', boost > 0);
  $('limit').style.transform = `scaleX(${mode === 'race' ? Math.max(0, left / limit) : 0})`;
  $('place').textContent = mode === 'count' ? 'Get ready' : `${ordinal(place())} place`;
  $('streak').textContent = boost > 0 ? 'Boost!' : streak > 1 ? `${streak} in a row` : '';
  $('clock').textContent = clock(me.done || time);
}
function finish() {
  mode = 'idle'; screen('end'); time = riders[0].done;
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
