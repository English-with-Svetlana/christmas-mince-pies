const vocabulary = [
  ['Rent a cottage', 'Deck the halls'],
  ['Be wrapped in a peaceful silence', 'Gather around the fireplace'],
  ['Come straight out of a postcard', 'Be adorned with a festive wreath'],
  ['Crunch of snow', 'Rent a cottage'],
  ['Be adorned with a festive wreath', 'Be wrapped in a peaceful silence'],
  ['Gather around the fireplace', 'Come straight out of a postcard'],
  ['Without a second thought', 'Crunch of snow'],
  ['Deck the halls', 'Without a second thought'],
];

const grammar = [
  'Present Simple', 'Present Continuous', 'Past Simple', 'Past Continuous',
  'Present Perfect', 'Past Perfect', 'Present Perfect Continuous', 'Past Perfect Continuous',
].map(tense => [tense]);

const centerlines = [350, 950];
const taskY = 900;
const holeDiameter = 142;
const sheetHeight = 700;
const trayHeight = 877;
const trayPosition = {x: 1553, y: 540};
const trayExit = () => translate(660, -35, 1.01, 4);
const wellColumns = [0.294, 0.702];
const wellRows = [0.153, 0.381, 0.609, 0.837];
const ovenAssets = ['mince_pie', 'oven_closed', 'oven'];
const prepAssets = ['pie_base', 'pie_filled', 'spoon_filling', 'spoon_empty', 'mincemeat', 'dough_star'];
const entryAssets = ['table', 'dough_sheet', 'baking_tray', 'round_cutter', 'dough_circle', 'check'];
const svgNamespace = 'http://www.w3.org/2000/svg';
const ease = 'cubic-bezier(.35,.05,.25,1)';

let assets, stage, sheets, motion, tray, confirm, sides;
let phase = 'loading';
let started = false;
let round = 0;
let mountPromise, artworkGate;
let onStarted = () => {};
const pendingArtwork = new Map();

export const hasStarted = () => started;
export function lockForReload() {
  phase = 'reloading';
  refreshControls();
}

function shuffle(cards) {
  const deck = cards.slice();
  for (let index = deck.length - 1; index > 0; index--) {
    const destination = Math.floor(Math.random() * (index + 1));
    [deck[index], deck[destination]] = [deck[destination], deck[index]];
  }
  return deck;
}

function element(tag, className, parent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (parent) parent.append(node);
  return node;
}

function svg(tag, attributes, parent) {
  const node = document.createElementNS(svgNamespace, tag);
  if (tag === 'image') trackArtwork(node, 'dough_sheet');
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (parent) parent.append(node);
  return node;
}

const assetUrl = name => './assets/' + assets[name][0];
const aspect = name => assets[name][1] / assets[name][2];
const decodes = new Map();

// Each attempt bounds both network loading and decoding. Only retries bypass cache.
const resourceTimeout = 8000;
function loadArtwork(node, name, retry = false, checkCurrent = true) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const isSvg = node.namespaceURI === svgNamespace;
    const cleanup = () => {
      clearTimeout(timer);
      node.removeEventListener('load', loaded);
      node.removeEventListener('error', failed);
    };
    const finish = error => {
      if (settled) return;
      settled = true;
      cleanup();
      error ? reject(error) : resolve();
    };
    const failed = () => finish(new Error('Artwork unavailable: ' + name));
    const loaded = () => {
      if (isSvg) return finish();
      if (!node.naturalWidth) return failed();
      if (typeof node.decode !== 'function') return finish();
      node.decode().then(() => finish(), failed);
    };
    const timer = setTimeout(failed, resourceTimeout);
    node.addEventListener('load', loaded);
    node.addEventListener('error', failed);
    if (retry) {
      const url = assetUrl(name) + '?retry=' + Date.now();
      if (isSvg) node.setAttribute('href', url);
      else node.src = url;
    } else if (checkCurrent && !isSvg && node.complete && node.getAttribute('src')) {
      loaded();
    }
  });
}

function trackArtwork(node, name) {
  const ready = loadArtwork(node, name, false, false);
  // Capture failure immediately, including artwork created before its next gate.
  pendingArtwork.set(node, {name, ready: ready.then(() => true, () => false)});
}

function decode(name, retry = false) {
  if (!decodes.has(name)) {
    const image = new Image();
    const ready = loadArtwork(image, name, false, false);
    image.src = assetUrl(name) + (retry ? '?retry=' + Date.now() : '');
    decodes.set(name, ready.catch(error => { decodes.delete(name); throw error; }));
  }
  return decodes.get(name);
}

let recoveryPanel;
function resourceStatus(message, retry) {
  if (!recoveryPanel) {
    recoveryPanel = element('div', '', document.body);
    recoveryPanel.setAttribute('role', 'status');
    recoveryPanel.style.cssText = 'position:fixed;z-index:100;left:50%;top:50%;transform:translate(-50%,-50%);max-width:90%;padding:16px;background:#3b241a;color:#fff4d9;border:1px solid #e2bd76;text-align:center;font:16px Georgia,serif';
  }
  recoveryPanel.replaceChildren();
  recoveryPanel.hidden = !message;
  if (!message) return;
  element('p', '', recoveryPanel).textContent = message;
  if (retry) {
    const button = element('button', '', recoveryPanel);
    button.type = 'button';
    button.textContent = 'Retry';
    button.addEventListener('click', () => { wakeAudio(); retry(); }, {once: true});
  }
}

async function recoverArtwork(operation) {
  for (;;) {
    const notice = setTimeout(() => resourceStatus('Loading artwork…'), 150);
    try {
      await operation();
      clearTimeout(notice);
      resourceStatus('');
      return;
    } catch {
      clearTimeout(notice);
      await new Promise(resolve => resourceStatus('Artwork could not load. Your progress is saved here.', resolve));
    }
  }
}

function validateArtwork() {
  if (artworkGate) return artworkGate;
  artworkGate = (async () => {
    while (pendingArtwork.size) {
      const batch = [...pendingArtwork];
      // Do not display a loading overlay on the successful cached path.
      const notice = setTimeout(() => resourceStatus('Loading artwork…'), 150);
      const failed = (await Promise.all(batch.map(async ([node, item]) =>
        await item.ready ? null : [node, item]))).filter(Boolean);
      clearTimeout(notice);
      resourceStatus('');
      if (failed.length) await recoverArtwork(async () => {
        await Promise.all(failed.map(([node, {name}]) => loadArtwork(node, name, true)));
      });
      for (const [node, item] of batch) {
        if (pendingArtwork.get(node) === item) pendingArtwork.delete(node);
      }
    }
  })().finally(() => { artworkGate = null; });
  return artworkGate;
}

async function requireAssets(names) {
  await recoverArtwork(async () => {
    await Promise.all(names.map(async name => {
      try { await decode(name); }
      catch { await decode(name, true); } // One automatic retry, then manual recovery.
    }));
  });
}

function artwork(name, className, parent) {
  const node = element('img', className, parent);
  node.alt = '';
  node.draggable = false;
  trackArtwork(node, name);
  node.src = assetUrl(name);
  return node;
}

function box(node, x, y, width, height = width) {
  Object.assign(node.style, {
    left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px',
  });
}

function sprite(name, parent, x, y, width, extra = '') {
  const node = artwork(name, 'sprite ' + extra, parent);
  const height = width / aspect(name);
  box(node, x - width / 2, y - height / 2, width, height);
  return node;
}

function buildSide(index, deck) {
  const width = sheetHeight * aspect('dough_sheet');
  const left = centerlines[index] - width / 2;
  const top = 36;
  const graphic = svg('svg', {class: 'sheet', width, height: sheetHeight, 'aria-hidden': 'true'}, sheets);
  box(graphic, left, top, width, sheetHeight);
  const layer = svg('g', {class: 'sheet-image'}, graphic);
  const mask = svg('mask', {
    id: 'holes-' + index, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width, height: sheetHeight,
  }, svg('defs', {}, graphic));
  svg('rect', {width, height: sheetHeight, fill: 'white'}, mask);
  svg('image', {
    href: assetUrl('dough_sheet'), width, height: sheetHeight, mask: 'url(#holes-' + index + ')',
  }, layer);

  const side = {index, deck: shuffle(deck), mask, selected: null, spots: []};
  for (let spot = 0; spot < 8; spot++) {
    const cx = width * (spot % 2 ? 0.70 : 0.30);
    const cy = [0.156, 0.385, 0.614, 0.843][Math.floor(spot / 2)] * sheetHeight;
    const button = element('button', 'cut', sheets);
    button.type = 'button';
    button.setAttribute('aria-label', (index ? 'Grammar' : 'Vocabulary') + ' cutout ' + (spot + 1));
    box(button, left + cx - holeDiameter / 2, top + cy - holeDiameter / 2, holeDiameter);
    const cell = {button, cx, cy, x: left + cx, y: top + cy, used: false};
    side.spots.push(cell);
    button.addEventListener('click', () => select(side, spot));
  }
  return side;
}

function refreshControls() {
  if (!sides) return;
  for (const side of sides) {
    for (const {button, used} of side.spots) {
      button.disabled = phase !== 'picking' || used || Boolean(side.selected);
    }
  }
  confirm.hidden = phase !== 'confirm';
  confirm.disabled = confirm.hidden;
}

const activeAnimations = new Set();

async function animate(node, frames, duration, easing = ease) {
  await validateArtwork();
  const animation = node.animate(frames, {duration, easing, fill: 'forwards'});
  activeAnimations.add(animation);
  if (document.hidden) animation.pause();
  return animation.finished.then(() => {
    // Transfer the final frame to inline style before discarding the animation.
    const {transform, opacity, filter} = frames.at(-1);
    if (transform !== undefined) node.style.transform = transform;
    if (opacity !== undefined) node.style.opacity = opacity;
    if (filter !== undefined) node.style.filter = filter;
    animation.cancel();
  }).finally(() => activeAnimations.delete(animation));
}

function syncAnimations() {
  for (const animation of activeAnimations) {
    if (document.hidden) animation.pause();
    else if (animation.playState === 'paused') animation.play();
  }
}

const translate = (x, y, scale = 1, angle = 0) =>
  `translate(${x}px, ${y}px) rotate(${angle}deg) scale(${scale})`;
const flip = angle => `perspective(840px) rotateY(${angle}deg)`;
const opacity = (node, from, to, duration) =>
  animate(node, [{opacity: from}, {opacity: to}], duration, 'linear');

function cutHole(side, cell) {
  svg('circle', {cx: cell.cx, cy: cell.cy, r: holeDiameter / 2, fill: 'black'}, side.mask);
  const edge = element('div', 'hole-edge', sheets);
  box(edge, cell.x - holeDiameter / 2, cell.y - holeDiameter / 2, holeDiameter);
  cell.button.hidden = true;
}

function taskCard(side, expressions) {
  const card = element('div', 'card', motion);
  box(card, centerlines[side.index] - 152, taskY - 152, 304);
  artwork('dough_circle', '', element('div', 'face', card));
  const front = element('div', 'face reveal', card);
  artwork('dough_circle', '', front);
  const text = element('div', 'task' + (side.index ? ' grammar' : ''), front);
  text.setAttribute('aria-hidden', 'true');
  text.setAttribute('aria-live', 'polite');
  for (const [index, expression] of expressions.entries()) {
    if (!side.index && index === 1) element('p', 'task-plus', text).textContent = '+';
    element('p', '', text).textContent = expression;
  }
  return {card, text};
}

async function select(side, spot) {
  const cell = side.spots[spot];
  if (phase !== 'picking' || cell.used || side.selected) return;
  const moveFocus = document.activeElement === cell.button;
  if (!started) {
    void document.fonts.load('400 27px Fraunces').catch(() => {});
    // Background warmup never blocks a cut or leaves rejected promises unhandled.
    Promise.all(prepAssets.map(decode)).then(() =>
      Promise.all(ovenAssets.map(decode))).catch(() => {});
  }
  started = true;
  onStarted();
  phase = 'cutting';
  cell.used = true;
  refreshControls();
  wakeAudio();

  const cutter = sprite('round_cutter', motion, cell.x, cell.y, 162, 'lifted');
  await animate(cutter, [
    {transform: translate(-210, -95, 1.06, -13), opacity: 0},
    {transform: translate(0, 0), opacity: 1},
  ], 370);
  sound('cut');
  await animate(cutter, [
    {transform: translate(0, 0), filter: 'drop-shadow(3px 7px 6px #2e140c66)'},
    {transform: translate(0, 0, 0.965, 5), filter: 'drop-shadow(0px 1px 2px #2e140c90)'},
  ], 175);
  cutHole(side, cell);
  const disk = sprite('dough_circle', motion, cell.x, cell.y, holeDiameter + 1, 'lifted');
  motion.insertBefore(disk, cutter);
  await animate(cutter, [
    {transform: translate(0, 0, 0.965, 5), opacity: 1},
    {transform: translate(165, -125, 1.06, 13), opacity: 0},
  ], 275);
  cutter.remove();
  sound('lift');
  await animate(disk, [
    {transform: translate(0, 0), offset: 0},
    {transform: translate(4, -16, 1.08, -3), offset: 0.24},
    {transform: translate(centerlines[side.index] - cell.x, taskY - cell.y, 304 / (holeDiameter + 1)), offset: 1},
  ], 550);
  const {card, text} = taskCard(side, side.deck[spot]);
  disk.remove();
  sound('flip');
  await animate(card, [{transform: flip(0)}, {transform: flip(180)}], 420);
  text.removeAttribute('aria-hidden');
  side.selected = card;
  phase = sides.every(sheet => sheet.selected) ? 'confirm' : 'picking';
  refreshControls();
  if (moveFocus) {
    if (phase === 'confirm') confirm.focus({preventScroll: true});
    else sides.find(sheet => !sheet.selected).spots.find(item => !item.used)?.button.focus({preventScroll: true});
  }
}

function buildTray() {
  const width = trayHeight * aspect('baking_tray');
  const group = element('div', 'tray', stage);
  box(group, trayPosition.x - width / 2, trayPosition.y - trayHeight / 2, width, trayHeight);
  box(artwork('baking_tray', 'sprite', group), 0, 0, width, trayHeight);
  const wells = wellRows.flatMap(row => wellColumns.map(column => ({
    x: width * column, y: trayHeight * row,
  })));
  return {group, wells, width, pies: []};
}

function placeInWell(asset, well, fraction, extra) {
  return sprite(asset, tray.group, well.x, well.y, tray.width * fraction, extra);
}

async function prepare() {
  if (phase !== 'confirm') return;
  phase = 'preparing';
  refreshControls();
  wakeAudio();

  await requireAssets(prepAssets);
  const well = tray.wells[round];
  const worldX = trayPosition.x - tray.width / 2 + well.x;
  const worldY = trayPosition.y - trayHeight / 2 + well.y;
  const width = tray.width * 0.345;
  const card = sides[0].selected;
  sound('flip');
  await Promise.all([
    animate(card, [{transform: flip(180)}, {transform: flip(360)}], 320),
    opacity(sides[1].selected, 1, 0, 320),
  ]);
  await animate(card, [
    {transform: translate(0, 0), offset: 0},
    {transform: translate((worldX - centerlines[0]) * 0.48, worldY - taskY - 76, 0.74, -7), offset: 0.53},
    {transform: translate(worldX - centerlines[0], worldY - taskY, width / 304), offset: 1},
  ], 685);
  const shell = placeInWell('pie_base', well, 0.345, 'pastry');
  shell.style.opacity = '0';
  sound('shell');
  await Promise.all([opacity(shell, 0, 1, 175), opacity(card, 1, 0, 175)]);

  // Both spoon assets use the same crop. The pivot follows the bowl, so
  // the switch to the empty spoon retains its position and angle.
  const spoonWidth = 322;
  const spoonHeight = spoonWidth / aspect('spoon_filling');
  const spoon = artwork('spoon_filling', 'sprite lifted', motion);
  const anchorX = worldX + 8;
  const anchorY = worldY - 36;
  box(spoon, anchorX - spoonWidth * 0.265, anchorY - spoonHeight * 0.70, spoonWidth, spoonHeight);
  spoon.style.transformOrigin = '26.5% 70%';
  sound('sweep');
  await animate(spoon, [
    {transform: translate(310, -160, 1, -14), opacity: 0},
    {transform: translate(0, 0, 1, -6), opacity: 1},
  ], 510);
  sound('spoon');
  await animate(spoon, [
    {transform: translate(0, 0, 1, -6)},
    {transform: translate(0, 5, 1, 17)},
  ], 200);
  const filling = sprite('mincemeat', motion, anchorX, anchorY + 4, width * 0.69);
  const filled = placeInWell('pie_filled', well, 0.345, 'pastry');
  filled.style.opacity = '0';
  trackArtwork(spoon, 'spoon_empty');
  spoon.src = assetUrl('spoon_empty');
  sound('filling');
  await Promise.all([
    animate(filling, [
      {transform: translate(0, 0, 1.12, 12)},
      {transform: translate(-8, 29, 0.98, 3)},
      {transform: translate(-8, 36, 0.96)},
    ], 300),
    animate(spoon, [
      {transform: translate(0, 5, 1, 17)},
      {transform: translate(25, -14, 1, 11)},
    ], 300),
  ]);
  await Promise.all([
    opacity(filled, 0, 1, 130),
    opacity(filling, 1, 0, 130),
    opacity(shell, 1, 0, 130),
  ]);
  shell.remove();
  filling.remove();

  const star = sprite('dough_star', motion, worldX, worldY, width * 0.78, 'star');
  const retreat = animate(spoon, [
    {transform: translate(25, -14, 1, 11), opacity: 1},
    {transform: translate(330, -157, 1, -9), opacity: 0},
  ], 490);
  await animate(star, [
    {transform: translate(-164, -141, 1.13, -22), opacity: 0, offset: 0},
    {transform: translate(-3, -23, 1.06, -4), opacity: 1, offset: 0.72},
    {transform: translate(0, 0), opacity: 1, offset: 1},
  ], 785);
  sound('star');
  await retreat;
  spoon.remove();
  star.remove();
  const top = placeInWell('dough_star', well, 0.345 * 0.78, 'star');
  tray.pies.push({filled, top});
  await validateArtwork();

  for (const side of sides) {
    side.selected.remove();
    side.selected = null;
  }
  round++;
  if (round === tray.wells.length) {
    await bake();
  } else {
    phase = 'picking';
    refreshControls();
  }
}

async function bake() {
  phase = 'baking';
  refreshControls();
  await requireAssets(ovenAssets);
  // Give the full raw tray a beat before taking it to the oven.
  await opacity(tray.group, 1, 1, 460);
  sound('tray');
  await animate(tray.group, [
    {transform: translate(0, 0)},
    {transform: trayExit()},
  ], 840);
  await showOven();
}

async function showOven() {
  const closedOven = artwork('oven_closed', 'oven', stage);
  const glow = element('div', 'glow', stage);
  sound('oven');
  const fadeBakingSound = startBakingSound();
  await Promise.all([
    opacity(closedOven, 0, 1, 610),
    opacity(glow, 0, 0.7, 610),
  ]);
  sheets.hidden = true;
  for (const {filled, top} of tray.pies) {
    filled.remove();
    top.remove();
  }
  for (const well of tray.wells) placeInWell('mince_pie', well, 0.35, 'pastry');
  tray.group.style.transform = translate(960 - trayPosition.x, 0, 1.105);
  await animate(glow, [{opacity: 0.7}, {opacity: 0.42}, {opacity: 0.79}], 1820);
  sound('timer');
  const openingDuration = 280;
  fadeBakingSound?.(openingDuration / 1000);
  const openOven = artwork('oven', 'oven', stage);
  sound('oven-door');
  await opacity(openOven, 0, 1, openingDuration);
  closedOven.remove();

  await opacity(openOven, 1, 1, 1500);
  const exitDuration = 750;
  await Promise.all([
    opacity(openOven, 1, 0, exitDuration),
    opacity(glow, 0.79, 0, exitDuration),
  ]);
  openOven.remove();
  glow.remove();
  phase = 'finished';
  celebrate();
}

function celebrate() {
  const layer = element('div', 'confetti', stage);
  layer.setAttribute('aria-hidden', 'true');
  const colors = ['#e4bc5b', '#f3d48a', '#a92536', '#ce4547', '#28704c', '#3a8a64'];
  const pieces = [];
  const between = (min, max) => min + Math.random() * (max - min);

  for (const direction of [1, -1]) {
    for (let index = 0; index < 25; index++) {
      const piece = element('div', 'confetti-piece', layer);
      const width = between(6, 12);
      box(piece, direction === 1 ? -width : 1920, 0, width, between(8, 19));
      piece.style.backgroundColor = colors[index % colors.length];
      const originY = between(310, 650);
      const distance = between(145, 580);
      const upward = between(135, 370);
      const gravity = between(275, 420);
      const spin = between(-320, 320);
      const angle = between(0, 360);
      const wobble = between(0, Math.PI * 2);
      const duration = between(2440, 2990);
      const frames = Array.from({length: 17}, (_, step) => {
        const progress = step / 16;
        const time = progress * duration / 1000;
        const x = direction * (distance * (1 - (1 - progress) ** 3) +
          16 * progress * Math.sin(wobble + time * 7));
        const y = originY - upward * time + gravity * time * time / 2;
        return {
          transform: `translate(${x}px, ${y}px) rotate(${angle + spin * progress}deg) rotateY(${angle + 375 * progress}deg)`,
          opacity: Math.min(1, (1 - progress) * 5),
        };
      });
      pieces.push({piece, frames, duration});
    }
  }

  playFanfare();
  void Promise.all(pieces.map(({piece, frames, duration}) =>
    animate(piece, frames, duration, 'linear')
  )).then(() => layer.remove());
}

let audio;
let noiseBuffer;
let mix;

function wakeAudio() {
  try {
    if (!audio) {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      mix = audio.createGain();
      mix.gain.value = 0.43;
      mix.connect(audio.destination);
      noiseBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      const samples = noiseBuffer.getChannelData(0);
      for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
    }
    if (audio.state === 'suspended') return audio.resume().catch(() => {});
  } catch {
    // Sound is optional, including when an embed blocks Web Audio.
  }
}

function texture(start, duration, frequency, volume, end = frequency, type = 'bandpass') {
  const source = audio.createBufferSource();
  source.buffer = noiseBuffer;
  const filter = audio.createBiquadFilter();
  filter.type = type;
  filter.Q.value = 0.8;
  filter.frequency.setValueAtTime(frequency, start);
  filter.frequency.exponentialRampToValueAtTime(end, start + duration);
  const envelope = audio.createGain();
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(volume, start + duration * 0.16);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(filter).connect(envelope).connect(mix);
  source.start(start);
  source.stop(start + duration);
}

function resonance(start, frequency, duration, volume) {
  const source = audio.createOscillator();
  source.frequency.value = frequency;
  const envelope = audio.createGain();
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(volume, start + 0.009);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(envelope).connect(mix);
  source.start(start);
  source.stop(start + duration);
}

function playFanfare() {
  if (!audio || audio.state !== 'running' || document.hidden) return;
  try {
    const start = audio.currentTime + 0.012;
    // An ascending pickup resolves to D major, with a soft chime above it.
    const notes = [
      [0, 440, 0.28, 0.105],
      [0.19, 587.33, 0.34, 0.115],
      [0.37, 739.99, 0.44, 0.115],
      [0.59, 293.66, 1.58, 0.100],
      [0.59, 440, 1.54, 0.062],
      [0.59, 587.33, 1.56, 0.078],
      [0.59, 739.99, 1.49, 0.050],
      [0.59, 880, 1.65, 0.108],
      [0.96, 1174.66, 1.49, 0.065],
      [1.26, 1479.98, 1.27, 0.048],
    ];
    for (const [offset, pitch, duration, volume] of notes) {
      resonance(start + offset, pitch, duration, volume);
      resonance(start + offset, pitch * 2.01, duration * 0.45, volume * 0.22);
    }
  } catch {
    // The visual celebration can still play when audio is unavailable.
  }
}

const textures = {
  cut: [0.17, 460, 0.34, 165],
  lift: [0.13, 640, 0.23, 290],
  flip: [0.20, 1250, 0.21, 430],
  shell: [0.18, 320, 0.36, 120],
  sweep: [0.30, 1050, 0.09, 580],
  spoon: [0.12, 2100, 0.19, 950],
  filling: [0.24, 450, 0.33, 230],
  star: [0.11, 525, 0.24, 195],
  tray: [0.63, 690, 0.29, 220],
  oven: [0.90, 260, 0.19, 170, 'lowpass'],
};

function sound(name) {
  if (!audio || audio.state !== 'running' || document.hidden) return;
  try {
    const time = audio.currentTime + 0.012;
    if (name === 'timer') {
      for (const lag of [0, 0.15, 0.29]) {
        const strike = time + lag;
        texture(strike, 0.095, 3200, 0.17, 1900);
        resonance(strike, 1250, 0.19, 0.095);
        resonance(strike, 1978, 0.15, 0.045);
        resonance(strike, 2825, 0.1, 0.024);
      }
      return;
    }
    if (name === 'oven-door') {
      // A soft latch release followed by the lower, longer hinge movement.
      texture(time + 0.05, 0.075, 1350, 0.10, 650);
      texture(time + 0.10, 0.29, 510, 0.14, 220);
      texture(time + 0.22, 0.15, 260, 0.065, 125, 'lowpass');
      return;
    }
    texture(time, ...textures[name]);
    if (name === 'spoon') resonance(time, 925, 0.12, 0.075);
    if (name === 'filling') texture(time + 0.09, 0.14, 300, 0.21, 130);
    if (name === 'tray') resonance(time + 0.045, 145, 0.4, 0.06);
  } catch {
    // Audio errors must never stop an animation or change game state.
  }
}

function startBakingSound() {
  if (!audio || audio.state === 'closed' || !noiseBuffer) return;
  try {
    const source = audio.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;

    const sizzle = audio.createBiquadFilter();
    sizzle.type = 'bandpass';
    sizzle.frequency.value = 2250;
    sizzle.Q.value = 0.65;
    const bubbles = audio.createBiquadFilter();
    bubbles.type = 'bandpass';
    bubbles.Q.value = 1.3;
    const fizz = audio.createGain();
    const pulse = audio.createGain();
    const fade = audio.createGain();
    const audible = audio.createGain();
    source.connect(sizzle).connect(fizz).connect(fade);
    source.connect(bubbles).connect(pulse).connect(fade);
    fade.connect(audible).connect(mix);

    const start = audio.currentTime;
    fade.gain.setValueAtTime(0, start);
    fade.gain.linearRampToValueAtTime(1, start + 0.24);
    // Soft, irregular bursts in the steady sizzle suggest escaping moisture.
    fizz.gain.value = 0.027;
    for (const [offset, strength] of [
      [0.21, 0.038], [0.56, 0.023], [0.84, 0.034],
      [1.24, 0.026], [1.39, 0.041], [1.88, 0.030],
      [2.12, 0.038], [2.43, 0.025], [2.70, 0.033],
    ]) fizz.gain.linearRampToValueAtTime(strength, start + offset);
    pulse.gain.setValueAtTime(0, start);
    for (const [offset, frequency, strength] of [
      [0.37, 380, 0.090], [0.96, 490, 0.060], [1.11, 440, 0.047],
      [1.68, 520, 0.075], [2.19, 410, 0.085], [2.54, 470, 0.049],
    ]) {
      const at = start + offset;
      bubbles.frequency.setValueAtTime(frequency, at);
      bubbles.frequency.exponentialRampToValueAtTime(frequency * 0.62, at + 0.14);
      pulse.gain.setValueAtTime(0, at);
      pulse.gain.linearRampToValueAtTime(strength, at + 0.026);
      pulse.gain.linearRampToValueAtTime(0, at + 0.14);
    }

    const syncVisibility = () => {
      audible.gain.setTargetAtTime(document.hidden ? 0 : 1, audio.currentTime, 0.02);
    };
    audible.gain.value = document.hidden ? 0 : 1;
    source.addEventListener('ended', () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      audible.disconnect();
    }, {once: true});
    source.start(start);
    document.addEventListener('visibilitychange', syncVisibility);

    return duration => {
      const end = audio.currentTime;
      fade.gain.setValueAtTime(1, end);
      fade.gain.linearRampToValueAtTime(0, end + duration);
      source.stop(end + duration);
    };
  } catch {
    // Baking audio is optional, like the other kitchen sounds.
  }
}

function mountTable(manifest) {
  assets = manifest;
  stage = document.querySelector('#stage');
  const fit = () => stage.style.setProperty('--scale', Math.min(innerWidth / 1920, innerHeight / 1080));
  fit();
  window.addEventListener('resize', fit, {passive: true});
  artwork('table', 'backdrop', stage);
  sheets = element('div', 'sheets', stage);
}

export function mount(manifest, options = {}) {
  if (!mountPromise) {
    onStarted = options.onStarted || onStarted;
    mountPromise = mountGame(manifest);
  }
  return mountPromise;
}

async function mountGame(manifest) {
  document.addEventListener('visibilitychange', syncAnimations);
  mountTable(manifest);
  sides = [buildSide(0, vocabulary), buildSide(1, grammar)];
  tray = buildTray();
  motion = element('div', 'motion', stage);
  confirm = element('button', 'confirm', stage);
  confirm.type = 'button';
  confirm.setAttribute('aria-label', 'Confirm the spoken answer');
  artwork('check', '', confirm);
  confirm.addEventListener('click', prepare);
  refreshControls();

  await requireAssets(['round_cutter', 'dough_circle']);
  await validateArtwork();
  if (phase === 'loading') phase = 'picking';
  refreshControls();
}

export async function mountOvenPreview(manifest, button) {
  mountTable(manifest);
  tray = buildTray();
  tray.group.style.transform = trayExit();
  document.addEventListener('visibilitychange', syncAnimations);
  await requireAssets(['table', 'baking_tray', ...ovenAssets]);
  await validateArtwork();
  button.disabled = false;
  button.addEventListener('click', async () => {
    const resume = wakeAudio();
    button.remove();
    if (resume) {
      // Give autoplay unlock a moment before the oven's first sound cue.
      await Promise.race([resume, new Promise(resolve => setTimeout(resolve, 150))]);
    }
    phase = 'baking';
    await showOven();
  }, {once: true});
}
