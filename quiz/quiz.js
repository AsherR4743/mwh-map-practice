const $ = id => document.getElementById(id);
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} } };
const ALL = MWH_CARDS.filter(c => MWH_BLANKS[c.f]).map(c => ({ ...c, s: MWH_BLANKS[c.f][0], ok: MWH_BLANKS[c.f].slice(1) }));
const DECKS = [['Everything', () => true], ['All people', c => c.k === 'People'], ['All terms', c => c.k === 'Terms'], ['Key dates', c => c.k === 'Dates'],
  ...['I', 'II', 'III', 'IV'].map(u => [`Unit ${u}`, c => c.u === u])];
$('deck').innerHTML = DECKS.map((d, i) => `<option value="${i}">${d[0]} (${ALL.filter(d[1]).length})</option>`).join('');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]] } return a };

/* ---------- checking an answer ---------- */
const NUM = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, xiv: 14, xvi: 16, first: 1, second: 2, third: 3, fourth: 4, sixth: 6, eighth: 8, fourteenth: 14, sixteenth: 16 };
function parse(t) {
  const words = t.normalize('NFD').replace(/[̀-ͯ'’.]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter(w => w && !['the', 'a', 'an', 'king', 'queen'].includes(w))
    .map(w => w === 'st' ? 'saint' : Object.hasOwn(NUM, w) ? String(NUM[w]) : w.replace(/^(\d+)(st|nd|rd|th)$/, '$1'));
  return { nums: words.filter(w => /^\d+$/.test(w)).join(' '), text: words.filter(w => !/^\d+$/.test(w)).join('') };
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
// 'right', 'wrong', or 'number' when the name is right but its number is missing.
function check(typed, accepted) {
  const t = parse(typed);
  let number = false;
  for (const a of accepted.map(parse)) {
    const near = distance(t.text, a.text) <= (a.text.length < 5 ? 0 : a.text.length < 9 ? 1 : 2);
    if (near && t.nums === a.nums) return 'right';
    if (near && a.text && a.nums && !t.nums) number = true;
  }
  return number ? 'number' : 'wrong';
}

const filled = (c, tag) => c.s.replace('___', () => `<${tag}>${c.ok[0]}</${tag}>`).replace(/> ([.,:])/g, '>$1');

/* ---------- the game ---------- */
let list = [], at = 0, points = 0, streak = 0, top_ = 0, right = 0, missed = [], hinted = false, open = false, left = 0, total = 0, last = 0;
const screen = id => ['home', 'play', 'end'].forEach(s => $(s).hidden = s !== id);
const bestKey = () => `mwh-blank-best-${$('deck').value}-${$('count').value}-${$('timer').value}`;
function showBest() { const b = store.get(bestKey()); $('best').textContent = b ? `Your best with these settings: ${(+b).toLocaleString()}` : '' }

function begin(cards) {
  list = cards; at = points = streak = top_ = right = 0; missed = [];
  screen('play'); ask();
}
function bar() { $('time').firstElementChild.style.transform = `scaleX(${total ? Math.max(0, left / total) : 1})` }
function stats() { $('num').textContent = `${at + 1} of ${list.length}`; $('streak').textContent = streak > 1 ? `🔥 ${streak} in a row` : ''; $('pts').textContent = `${points.toLocaleString()} points` }

function ask() {
  const [before, after] = list[at].s.split('___');
  document.body.dataset.r = ''; document.body.dataset.c = at % 4;
  $('card').innerHTML = `${before}<input id="ans" aria-label="Missing word" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">${after}`;
  $('card').classList.remove('in'); void $('card').offsetWidth; $('card').classList.add('in');
  $('note').textContent = ''; $('note').hidden = $('acts').hidden = false; $('fb').hidden = $('next').hidden = true;
  $('hint').disabled = false; hinted = false;
  total = left = +$('timer').value; $('time').hidden = !total;
  stats(); bar(); open = true; last = performance.now();
  $('ans').focus();
}
setInterval(() => {
  const now = performance.now(), dt = Math.min(now - last, 500) / 1000; // switching tabs doesn't burn the clock
  last = now;
  if (!open || !total) return;
  left -= dt; bar();
  if (left <= 0) { const t = $('ans').value; finish(t.trim() && check(t, list[at].ok) === 'right', 'Time’s up') }
}, 100);

function finish(good, title) {
  if (!open) return; open = false;
  const c = list[at], typed = $('ans').value.trim();
  let gain = 0;
  if (good) {
    streak++; right++; top_ = Math.max(top_, streak);
    gain = Math.round((500 + (total ? 500 * Math.max(0, left) / total : 0)) / (hinted ? 2 : 1)) + 100 * Math.min(streak - 1, 5);
    points += gain;
  } else { streak = 0; missed.push(c) }
  document.body.dataset.r = good ? 'right' : 'wrong';
  $('card').innerHTML = filled(c, 'b');
  $('note').hidden = $('acts').hidden = true; $('fb').hidden = $('next').hidden = false;
  $('fbh').textContent = good ? `Correct! +${gain.toLocaleString()}` : title || 'Not quite';
  $('fbp').textContent = good ? '' : `${typed ? `You typed “${typed}”. ` : ''}The answer is ${c.ok[0]}.`;
  $('next').textContent = at + 1 < list.length ? 'Next' : 'See my score';
  stats(); $('next').focus();
}
$('form').onsubmit = e => {
  e.preventDefault();
  if (!open) return;
  const t = $('ans').value;
  if (!t.trim()) { $('note').textContent = 'Type an answer first.'; return $('ans').focus() }
  const r = check(t, list[at].ok);
  if (r === 'number') { $('note').textContent = 'Right name, but which one? Add the number, like “IV” or “4”.'; return $('ans').focus() }
  finish(r === 'right');
};
$('hint').onclick = () => {
  hinted = true; $('hint').disabled = true;
  const a = list[at].ok[0];
  $('note').textContent = `Hint: ${a.split(' ').map(w => w[0] + ' _'.repeat(w.length - 1)).join('    ')}`;
  $('ans').focus();
};
$('idk').onclick = () => finish(false, 'Here’s the answer');
$('next').onclick = () => { if (++at < list.length) ask(); else end() };

function end() {
  document.body.dataset.r = ''; document.body.dataset.c = 0;
  screen('end');
  const isDeck = !list.practice, best = +store.get(bestKey()) || 0, record = isDeck && points > best;
  if (record) store.set(bestKey(), points);
  $('final').textContent = points.toLocaleString();
  $('sum').textContent = `${right} of ${list.length} right. Longest streak: ${top_}.${record ? ' New best score!' : isDeck && best ? ` Your best is ${best.toLocaleString()}.` : ''}`;
  $('redo').hidden = $('mh').hidden = !missed.length;
  $('miss').innerHTML = missed.map(c => `<li>${filled(c, 'strong')}</li>`).join('');
  $('again').focus();
}
const fresh = () => begin(shuffle(ALL.filter(DECKS[$('deck').value][1])).slice(0, +$('count').value));
$('start').onclick = $('again').onclick = fresh;
$('redo').onclick = () => { const l = shuffle([...missed]); l.practice = true; begin(l) };
$('back').onclick = () => { screen('home'); showBest() };
for (const id of ['deck', 'count', 'timer']) {
  const v = store.get(`mwh-blank-${id}`);
  if (v && [...$(id).options].some(o => o.value === v)) $(id).value = v;
  $(id).onchange = () => { store.set(`mwh-blank-${id}`, $(id).value); showBest() };
}
showBest();
