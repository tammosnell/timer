const root = document.documentElement;
const clock = document.getElementById('clock');
const clockWrap = document.getElementById('clockWrap');
const cards = { h: clock.querySelector('[data-field="h"]'), m: clock.querySelector('[data-field="m"]'), s: clock.querySelector('[data-field="s"]') };
const playBtn = document.getElementById('playBtn');
const pauseBtn = document.getElementById('pauseBtn');
const stopBtn = document.getElementById('stopBtn');
const menuBtn = document.getElementById('menuBtn');
const menu = document.getElementById('menu');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pageTitle = document.title;
const baseTitle = 'Most Simple Timer';
const UNIT = { h: 3600, m: 60, s: 1 };
const ORDER = ['h', 'm', 's'];

// Sichtbare Felder
const visible = { h: true, m: true, s: true };
const visibleFields = () => ORDER.filter(k => visible[k]);

// Eingestellte Zeit
// Seiten wie /5-minute-timer setzen window.PRESET, bevor dieses Skript lädt
const PRESET = window.PRESET || null;
const input = { h: PRESET?.h || 0, m: PRESET?.m || 0, s: PRESET?.s || 0 };
const duration = () => input.h * 3600 + input.m * 60 + input.s;
// Das größte sichtbare Feld darf bis 99 gehen, die anderen bis 59
const maxFor = (f) => (visibleFields()[0] === f ? 99 : 59);

// Zustand: 'idle' (Startposition), 'running', 'paused'
let state = 'idle';
let endTime = 0;
let pausedDiff = 0;
let alarmFired = false;
let tickId = null;
let audioCtx = null;

// Auswahl / Eingabe
let selected = PRESET ? null : 's';   // nur beim Öffnen ist Sekunden ausgewählt (ohne feste Zeit)
let buffer = '';

const pad = (n) => String(n).padStart(2, '0');

/* ---------- Klappkarten ---------- */
function setCard(card, value, animate = true) {
  if (card.dataset.v === value) return;
  const old = card.dataset.v ?? value;
  card.dataset.v = value;
  const [top, bottom] = card.querySelectorAll('.half span');
  const [fTop, fBottom] = card.querySelectorAll('.flap span');
  if (!animate || reduceMotion || old === value || card.classList.contains('hidden')) {
    clearTimeout(card._t);
    card.classList.remove('flipping');
    top.textContent = bottom.textContent = value;
    return;
  }
  top.textContent = value;
  bottom.textContent = old;
  fTop.textContent = old;
  fBottom.textContent = value;
  card.classList.remove('flipping');
  void card.offsetWidth;
  card.classList.add('flipping');
  clearTimeout(card._t);
  card._t = setTimeout(() => {
    bottom.textContent = value;
    card.classList.remove('flipping');
  }, 580);
}

// Verteilt eine Sekundenzahl auf die sichtbaren Felder.
// Jedes Feld zeigt seinen normalen Uhr-Anteil; nur das größte sichtbare Feld
// nimmt alles darüber mit auf (z. B. 90 Minuten, wenn Stunden aus sind).
function split(totalSec, roundUp) {
  const vis = visibleFields();
  const value = roundUp ? Math.ceil(totalSec) : Math.floor(totalSec);
  const out = { h: 0, m: 0, s: 0 };
  const part = { h: Math.floor(value / 3600), m: Math.floor(value / 60) % 60, s: value % 60 };
  for (const k of vis) {
    out[k] = k === vis[0] ? Math.floor(value / UNIT[k]) : part[k];
    out[k] = Math.min(99, out[k]);
  }
  return out;
}

// roundUp: Countdown rundet auf (bis zur letzten Sekunde steht 1 da), Minus-Zeit rundet ab
function show(totalSec, negative, roundUp) {
  const v = split(totalSec, roundUp);
  for (const k of ORDER) setCard(cards[k], pad(v[k]));
  clockWrap.classList.toggle('negative', negative);
  const txt = visibleFields().map(k => pad(v[k])).join(':');
  document.title = `${negative ? '−' : ''}${txt} · ${baseTitle}`;
}

/* ---------- Anzeige im Ruhezustand inkl. Eingabe ---------- */
function activeField() {
  return state === 'idle' ? selected : null;
}

function renderIdle(animate = true) {
  const shown = { ...input };
  const f = activeField();
  if (f && buffer) shown[f] = Number(buffer);
  for (const k of ORDER) setCard(cards[k], pad(shown[k]), animate);
  clockWrap.classList.remove('negative');
  document.title = pageTitle;
  for (const k of ORDER) cards[k].classList.toggle('selected', k === f);
  clock.classList.toggle('editable', state === 'idle');
}

function commitBuffer() {
  const f = activeField();
  if (f && buffer) input[f] = Math.min(maxFor(f), Number(buffer));
  buffer = '';
}

function selectField(f) {
  if (state !== 'idle') return;
  commitBuffer();
  selected = f;
  buffer = '';
  renderIdle(false);
}

function deselect() {
  commitBuffer();
  selected = null;
  renderIdle(false);
}

function typeDigit(d) {
  const f = activeField();
  if (!f) return;
  buffer += d;
  if (buffer.length >= 2) {
    input[f] = Math.min(maxFor(f), Number(buffer));
    buffer = '';
    selected = null;          // nach zwei Ziffern Auswahl entfernen
  }
  renderIdle(false);
}

/* ---------- Laufender Timer ---------- */
function tick() {
  const diff = endTime - Date.now();
  if (diff > 0) {
    show(diff / 1000, false, true);
  } else {
    const elapsed = -diff / 1000;
    show(elapsed, Math.floor(elapsed) >= 1, false);
    if (!alarmFired) {
      alarmFired = true;
      if (duration() > 0) fireAlarm();
    }
  }
}

function play() {
  if (state === 'running') return;
  initAudio();
  if (state === 'idle') {
    commitBuffer();
    selected = null;
    for (const k of ORDER) cards[k].classList.remove('selected');
    clock.classList.remove('editable');
    endTime = Date.now() + duration() * 1000;
    alarmFired = false;
  } else {
    endTime = Date.now() + pausedDiff;
  }
  state = 'running';
  tickId = setInterval(tick, 100);
  tick();
  updateButtons();
}

function pause() {
  if (state !== 'running') return;
  clearInterval(tickId);
  pausedDiff = endTime - Date.now();
  state = 'paused';
  updateButtons();
}

function stop() {
  clearInterval(tickId);
  clock.classList.remove('alarm');
  input.h = input.m = input.s = 0;   // Zurücksetzen: immer 00:00:00
  state = 'idle';
  selected = null;
  buffer = '';
  renderIdle();
  updateButtons();
}

function updateButtons() {
  playBtn.disabled = state === 'running';
  pauseBtn.disabled = state !== 'running';
}

/* ---------- Alarm ---------- */
function fireAlarm() {
  clock.classList.add('alarm');      // bleibt an, bis zurückgesetzt wird
  beep();
}

function initAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { audioCtx = null; }
}

function beep() {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime;
  for (let i = 0; i < 6; i++) {
    const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    const t = t0 + i * 0.35 + (i >= 3 ? 0.5 : 0);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.27);
  }
}

/* ---------- Größe ---------- */
const sizeRange = document.getElementById('sizeRange');

function layout() {
  const n = visibleFields().length;
  const W = window.innerWidth, H = window.innerHeight;
  const blockUnits = n * 1.12 + (n - 1) * 0.1 + 0.2;   // Breite des Blocks in Einheiten von --h
  let h = (sizeRange.value / 100) * W / blockUnits;    // gewünschter Anteil an der Fensterbreite
  h = Math.min(h, (W - 32) / blockUnits);          // passt immer ins Fenster
  h = Math.min(h, (H / 2 - 100) / 0.6);                 // nicht in die Bedienelemente ragen
  h = Math.max(h, 40);
  root.style.setProperty('--h', h.toFixed(1) + 'px');
}
sizeRange.addEventListener('input', layout);
window.addEventListener('resize', layout);

/* ---------- Felder ein-/ausblenden ---------- */
const toggles = [...document.querySelectorAll('[data-toggle]')];

function applyVisibility() {
  for (const k of ORDER) cards[k].classList.toggle('hidden', !visible[k]);
  // Das letzte sichtbare Feld lässt sich nicht ausschalten
  const count = visibleFields().length;
  toggles.forEach(t => { t.disabled = count === 1 && t.checked; });
  if (state === 'idle') {
    for (const k of ORDER) if (!visible[k]) input[k] = 0;
    for (const k of ORDER) input[k] = Math.min(maxFor(k), input[k]);
    if (selected && !visible[selected]) { selected = null; buffer = ''; }
    renderIdle(false);
  } else if (state === 'paused') {
    const diff = pausedDiff;
    if (diff > 0) show(diff / 1000, false, true);
    else show(-diff / 1000, diff <= -1000, false);
  } else {
    tick();
  }
  layout();
}

toggles.forEach(t => t.addEventListener('change', () => {
  visible[t.dataset.toggle] = t.checked;
  applyVisibility();
}));

/* ---------- Hintergrund (nur für diese Sitzung) ---------- */
const COLORS = [
  { name: 'Default',  value: '#1c1c1e' },
  { name: 'Purple',     value: '#cdb4f0' },
  { name: 'Blue',     value: '#b3d4f5' },
  { name: 'Green',     value: '#b9e4c9' },
  { name: 'Orange',   value: '#f8c9a0' },
  { name: 'Red',      value: '#f4b0b0' },
];
const swatches = document.getElementById('swatches');
const fileInput = document.getElementById('fileInput');
let bgUrl = null;

COLORS.forEach((c, i) => {
  const b = document.createElement('button');
  b.className = 'swatch' + (i === 0 ? ' active' : '');
  b.style.background = c.value;
  b.title = c.name;
  b.setAttribute('aria-label', 'Background ' + c.name);
  b.addEventListener('click', () => setBgColor(c.value, b));
  swatches.appendChild(b);
});

function clearImage() {
  if (bgUrl) URL.revokeObjectURL(bgUrl);
  bgUrl = null;
  document.body.style.backgroundImage = '';
}

function setBgColor(color, btn) {
  clearImage();
  document.body.style.backgroundColor = color;
  document.body.classList.toggle('light-bg', color !== COLORS[0].value);
  swatches.querySelectorAll('.swatch').forEach(s => s.classList.toggle('active', s === btn));
}

function setBgImage(file) {
  if (!file || !file.type.startsWith('image/')) return;
  clearImage();
  bgUrl = URL.createObjectURL(file);        // bleibt nur im Speicher dieser Sitzung
  document.body.style.backgroundImage = `url("${bgUrl}")`;
  document.body.classList.remove('light-bg');
  swatches.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
}

document.getElementById('uploadBtn').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { setBgImage(fileInput.files[0]); fileInput.value = ''; });
document.getElementById('resetBgBtn').addEventListener('click', () =>
  setBgColor(COLORS[0].value, swatches.firstElementChild));


/* ---------- Ereignisse ---------- */
playBtn.addEventListener('click', play);
pauseBtn.addEventListener('click', pause);
stopBtn.addEventListener('click', stop);

for (const k of ORDER) {
  cards[k].addEventListener('click', (e) => {
    e.stopPropagation();
    selectField(k);
  });
}

document.addEventListener('click', (e) => {
  const inMenu = menu.contains(e.target) || menuBtn.contains(e.target);
  if (!inMenu) {
    menu.classList.remove('open');
    menuBtn.setAttribute('aria-expanded', 'false');
  }
  if (state === 'idle' && selected && !e.target.closest('.controls')) deselect();
});

menuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const open = menu.classList.toggle('open');
  menuBtn.setAttribute('aria-expanded', String(open));
  if (state === 'idle' && selected) deselect();
});

// Nur Zahlen werden angenommen
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.matches && e.target.matches('input')) return;
  if (/^[0-9]$/.test(e.key)) {
    e.preventDefault();
    typeDigit(e.key);
  }
});

layout();
renderIdle();
updateButtons();
