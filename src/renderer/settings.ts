import { AGENTS, type AgentId } from '../core/agents.ts';
import { isIdea } from '../core/brain.ts';
import type { Clip, Group } from '../core/clip.ts';
import { DEFAULT_LOOK, PRESETS, type Look } from '../core/look.ts';
import { PixelBuffer } from '../core/pixels.ts';
import { drawPoco, FLOOR, GRID, type Anchors } from '../core/poco.ts';
import { REST, type Pose } from '../core/pose.ts';
import { runOf, RUNS, RUN_STYLES } from '../core/running.ts';
import { drawClip, drawScene } from '../core/scene.ts';
import { DEFAULTS, type Message, type Settings } from '../core/settings.ts';
import { SHORTCUTS } from '../core/shortcuts.ts';
import { Stage } from '../core/stage.ts';
import type { Change, SettingsBridge, State } from '../preload/settings.ts';
import { paintYard } from './yard.ts';

declare global { interface Window { poco: SettingsBridge } }

const MAC = navigator.platform.startsWith('Mac'), WINDOWS = navigator.platform.startsWith('Win');
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const calmly = matchMedia('(prefers-reduced-motion: reduce)'), night = matchMedia('(prefers-color-scheme: dark)');

let state: State;
/** Everything on the page that shows a setting, so that it follows changes made elsewhere, such as in the menu. */
const follow: ((s: Settings) => void)[] = [];
const save = (change: Change): void => window.poco.patch(change);

type Child = Node | string;
const minutes = (v: number): string => (v === 1 ? '1 minute' : `${v} minutes`);
const seconds = (v: number): string => `${v} seconds`;
function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, v] of Object.entries(props)) {
    if (name in el && !name.startsWith('aria')) Object.assign(el, { [name]: v });
    else el.setAttribute(name, String(v));
  }
  el.append(...children);
  return el;
}

// Controls

let ids = 0;
function row(label: string, control: HTMLElement[], help = ''): HTMLElement {
  const id = control[0]!.id ||= `c${ids++}`;
  const words = make('label', { htmlFor: id, className: 'words' }, label);
  if (help) words.append(make('small', {}, help));
  return make('div', { className: 'row' }, words, make('span', { className: 'control' }, ...control));
}
function toggle(label: string, get: (s: Settings) => boolean, set: (on: boolean) => Change, help = ''): HTMLElement {
  const box = make('input', { type: 'checkbox', className: 'switch' });
  box.setAttribute('role', 'switch');
  box.addEventListener('change', () => save(set(box.checked)));
  follow.push(s => { box.checked = get(s); });
  return row(label, [box], help);
}
function slider(label: string, [min, max, step]: [number, number, number], say: (v: number) => string, get: (s: Settings) => number, set: (v: number) => Change, help = ''): HTMLElement {
  const input = make('input', { type: 'range', min, max, step }), out = make('output');
  const show = (v: number): void => { out.textContent = say(v); input.setAttribute('aria-valuetext', say(v)); };
  input.addEventListener('input', () => { show(input.valueAsNumber); save(set(input.valueAsNumber)); });
  // While you drag, the slider follows your hand and not the saved value, which is a moment behind.
  follow.push(s => { if (input.matches(':active')) return; input.value = String(get(s)); show(get(s)); });
  return row(label, [input, out], help);
}
function words(label: string, max: number, hint: string, get: (s: Settings) => string, set: (v: string) => Change, help = ''): HTMLElement {
  const input = make('input', { type: 'text', maxLength: max, placeholder: hint });
  input.addEventListener('input', () => save(set(input.value)));
  follow.push(s => { if (input.value !== get(s) && document.activeElement !== input) input.value = get(s); });
  return row(label, [input], help);
}
/** A reminder that can be switched off, which is saved as 0 minutes. */
function every(label: string, usual: number, get: (s: Settings) => number, set: (v: number) => Change): HTMLElement {
  let last = usual;
  const box = make('input', { type: 'checkbox', className: 'switch' }), input = make('input', { type: 'number', min: 1, max: 480, 'aria-label': `${label}, every how many minutes` });
  box.setAttribute('role', 'switch');
  const unit = make('span', {}, 'minutes');
  box.addEventListener('change', () => save(set(box.checked ? last : 0)));
  input.addEventListener('change', () => { if (input.checkValidity() && input.value) save(set(input.valueAsNumber)); else input.value = String(last); });
  follow.push(s => {
    const v = get(s);
    if (v) last = v;
    box.checked = v > 0;
    input.hidden = unit.hidden = v === 0;
    input.value = String(last);
  });
  const line = row(label, [box]);
  line.querySelector('.control')!.prepend(make('span', { hidden: false }, input), unit);
  return line;
}
function choices<T extends string>(label: string, options: { id: T; name: string; picture?: HTMLCanvasElement }[], get: (s: Settings) => T | null, set: (v: T) => Change): HTMLElement {
  const group = `g${ids++}`, box = make('div', { className: 'choices' });
  for (const { id, name, picture } of options) {
    const input = make('input', { type: 'radio', name: group, value: id });
    input.addEventListener('change', () => save(set(id)));
    follow.push(s => { input.checked = get(s) === id; });
    box.append(make('label', {}, input, ...(picture ? [picture] : []), name));
  }
  return section(label, box);
}
function section(title: string, ...children: Child[]): HTMLFieldSetElement {
  return make('fieldset', {}, make('legend', {}, title), ...children);
}

// Little Pocos

interface Mini { draw: (seconds: number) => void }
const visible = new Set<Mini>(), minis = new WeakMap<Element, Mini>();
const watch = new IntersectionObserver(entries => {
  for (const e of entries) { const m = minis.get(e.target)!; if (e.isIntersecting) { visible.add(m); m.draw(0); } else visible.delete(m); }
});
const buffer = new PixelBuffer(GRID, GRID);
const paint = (canvas: HTMLCanvasElement, x = 0, y = 0): void =>
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buffer.data), GRID, GRID), -x, -y);

type Part = [x: number, y: number, w: number, h: number];
/** A small picture that moves while it can be seen. */
function film(draw: (seconds: number) => void, [x, y, w, h]: Part): HTMLCanvasElement {
  const canvas = make('canvas', { width: w, height: h, 'aria-hidden': 'true' });
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  minis.set(canvas, { draw: t => { buffer.clear(); draw(t); paint(canvas, x, y); } });
  watch.observe(canvas);
  return canvas;
}
const mini = (look: () => Look, pose: Partial<Pose>, part: Part): HTMLCanvasElement => film(t => drawPoco(buffer, { ...REST, ...pose }, look(), t), part);

// Tabs

const HEAD: Part = [18, 14, 60, 54], WHOLE: Part = [10, 28, 76, 60], ALL: Part = [6, 6, 84, 82];
const look = (): Look => state.settings.look;
const inColor = (more: Partial<Look>): Look => ({ ...DEFAULT_LOOK, ...look(), ink: 'off', ...more });
const colors = {} as Record<'body' | 'ears' | 'belly' | 'collar', HTMLInputElement>;

function coat(): HTMLElement[] {
  const painted = make('div'), plain = make('div', {}, toggle('Swap black and white', s => s.look.ink === 'inverted', on => ({ look: { ink: on ? 'inverted' : 'on' } }), 'Black fur with white lines, for dark desktops.'));
  painted.append(
    choices('Coat', Object.entries(PRESETS).map(([id, preset]) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), picture: mini(() => inColor({ ...preset, marking: 'none' }), {}, HEAD) })),
      s => Object.entries(PRESETS).find(([, p]) => p.body === s.look.body && p.ears === s.look.ears && p.belly === s.look.belly)?.[0] ?? null,
      id => ({ look: PRESETS[id]! })),
    section('Your own colors', ...([['body', 'Fur'], ['ears', 'Ears and markings'], ['belly', 'Belly and muzzle'], ['collar', 'Collar']] as const).map(([part, label]) => {
      const input = colors[part] = make('input', { type: 'color' });
      input.addEventListener('input', () => save({ look: { [part]: input.value } }));
      follow.push(s => { if (document.activeElement !== input) input.value = s.look[part]; });
      return row(label, [input]);
    })),
  );
  follow.push(s => { painted.hidden = s.look.ink !== 'off'; plain.hidden = s.look.ink === 'off'; });
  return [
    choices('Colors', [
      { id: 'off', name: 'Color', picture: mini(() => inColor({}), {}, HEAD) },
      { id: 'on', name: 'Black and white', picture: mini(() => ({ ...look(), ink: look().ink === 'off' ? 'on' : look().ink }), {}, HEAD) },
    ], s => (s.look.ink === 'off' ? 'off' : 'on'), id => ({ look: { ink: id as 'off' | 'on' } })),
    plain, painted,
    choices('Markings', ([['none', 'None'], ['patch', 'Eye patch'], ['spots', 'Spots'], ['socks', 'Socks']] as const).map(([id, name]) => ({ id, name, picture: mini(() => ({ ...look(), marking: id }), {}, WHOLE) })),
      s => s.look.marking, marking => ({ look: { marking } })),
    section('Halo', toggle('Show the halo', s => s.look.halo, halo => ({ look: { halo } }))),
  ];
}

function tail(): HTMLElement[] {
  const pose = { view: 'side', sit: 0 } as const, area: Part = [6, 14, 84, 74];
  const picture = (more: Partial<Look['tail']>) => mini(() => ({ ...look(), tail: { ...look().tail, ...more } }), pose, area);
  return [
    choices('Shape', ([['stub', 'Short'], ['curl', 'Curly'], ['long', 'Long']] as const).map(([id, name]) => ({ id, name, picture: picture({ shape: id }) })), s => s.look.tail.shape, shape => ({ look: { tail: { shape } } })),
    choices('How it wags', ([['gentle', 'Gently'], ['happy', 'Happily'], ['helicopter', 'Like a helicopter']] as const).map(([id, name]) => ({ id, name, picture: picture({ style: id }) })), s => s.look.tail.style, style => ({ look: { tail: { style } } })),
    section('Fine tuning',
      slider('Speed', [0, 2, 0.1], v => (v === 0 ? 'Still' : `${Math.round(v * 100)}%`), s => s.look.tail.speed, speed => ({ look: { tail: { speed } } })),
      slider('How far it swings', [0, 2, 0.1], v => (v === 0 ? 'Still' : `${Math.round(v * 100)}%`), s => s.look.tail.width, width => ({ look: { tail: { width } } })),
      toggle('Follow the mood', s => s.look.tail.followMood, followMood => ({ look: { tail: { followMood } } }), 'Wags harder when Poco is happy, and rests when Poco sleeps.')),
  ];
}

const GROUPS: [Group, string, string][] = [
  ['touch', 'With you', 'Poco answers what you do.'],
  ['alone', 'On their own', 'Ideas Poco has while you work.'],
  ['god', 'Small miracles', 'Poco is a god, after all.'],
  ['helper', 'Helping out', 'For breaks, focus and messages.'],
];
function tricks(clips: Clip[]): HTMLElement[] {
  return GROUPS.map(([group, title, about]) => section(title, make('p', { className: 'note' }, about), make('div', { className: 'tricks' }, ...clips.filter(c => c.group === group).map(clip => {
    const canvas = make('canvas', { width: GRID, height: GRID, 'aria-hidden': 'true' });
    minis.set(canvas, { draw: t => { buffer.clear(); drawClip(buffer, clip, calmly.matches ? clip.seconds * 0.45 : t % (clip.seconds + (clip.loop ? 0 : 0.7)), look(), 1); paint(canvas); } });
    watch.observe(canvas);
    const play = make('button', { type: 'button', className: 'play', title: `Play ${clip.name}`, 'aria-label': `Play ${clip.name}` }, canvas);
    play.addEventListener('click', () => { window.poco.play(clip.id); show(clip); });
    const box = make('input', { type: 'checkbox', className: 'switch', id: `on-${clip.id}` });
    box.setAttribute('role', 'switch');
    const often = state.settings.animations[clip.id]?.often ?? 'normal';
    const select = make('select', { 'aria-label': `How often Poco does ${clip.name}` }, ...([['rare', 'Rarely'], ['normal', 'Sometimes'], ['often', 'Often']] as const).map(([value, name]) => make('option', { value }, name)));
    select.value = often;
    const change = (): void => save({ animations: { [clip.id]: { on: box.checked, often: select.value as 'rare' } } });
    box.addEventListener('change', change);
    select.addEventListener('change', change);
    const card = make('div', { className: 'trick' }, play, make('span', { className: 'line' }, make('label', { htmlFor: box.id }, clip.name), box), ...(isIdea(clip) ? [select] : []));
    follow.push(s => {
      const a = s.animations[clip.id];
      box.checked = a?.on ?? true;
      select.value = a?.often ?? 'normal';
      select.disabled = !box.checked;
      card.classList.toggle('off', !box.checked);
    });
    return card;
  }))));
}

function breaks(): HTMLElement[] {
  const list = make('ul', { className: 'messages' }), empty = make('p', { className: 'note' }, 'Nothing yet. Write something below, and Poco brings it to you at that time.');
  follow.push(s => {
    empty.hidden = s.messages.length > 0;
    list.replaceChildren(...s.messages.map(m => {
      const remove = make('button', { type: 'button', className: 'button', 'aria-label': `Remove ${m.text}` }, 'Remove');
      remove.addEventListener('click', () => save({ messages: state.settings.messages.filter(x => x.id !== m.id) }));
      return make('li', {}, make('strong', {}, m.at), make('span', { className: 'text' }, m.text), make('span', {}, m.daily ? 'Every day' : 'Once'), remove);
    }));
  });
  const text = make('input', { type: 'text', maxLength: 140, placeholder: 'Call the dentist', required: true, 'aria-label': 'What Poco should say' });
  const time = make('input', { type: 'time', required: true, value: '15:00', 'aria-label': 'When' }), daily = make('input', { type: 'checkbox', id: 'daily' });
  const form = make('form', { className: 'add' }, text, time, make('label', { htmlFor: 'daily' }, daily, ' Every day'), make('button', { className: 'button' }, 'Add message'));
  form.addEventListener('submit', e => {
    e.preventDefault();
    const message: Message = { id: crypto.randomUUID(), text: text.value.trim(), at: time.value, daily: daily.checked };
    if (!message.text) return;
    save({ messages: [...state.settings.messages, message] });
    text.value = '';
    text.focus();
  });
  return [
    section('Relax together',
      every('Offer a break', DEFAULTS.relax.everyMinutes, s => s.relax.everyMinutes, everyMinutes => ({ relax: { everyMinutes } })),
      slider('How long', [1, 30, 1], minutes, s => s.relax.minutes, v => ({ relax: { minutes: v } })),
      slider('Breathe in', [2, 10, 1], seconds, s => s.relax.breatheIn, breatheIn => ({ relax: { breatheIn } })),
      slider('Breathe out', [2, 12, 1], seconds, s => s.relax.breatheOut, breatheOut => ({ relax: { breatheOut } }))),
    section('Reminders',
      every('Stretch', DEFAULTS.stretchEvery, s => s.stretchEvery, stretchEvery => ({ stretchEvery })),
      every('Drink water', DEFAULTS.waterEvery, s => s.waterEvery, waterEvery => ({ waterEvery }))),
    section('Focus timer',
      slider('Work', [5, 90, 5], minutes, s => s.focus.work, work => ({ focus: { work } })),
      slider('Break', [1, 30, 1], minutes, s => s.focus.rest, rest => ({ focus: { rest } })),
      slider('Rounds', [1, 12, 1], v => String(v), s => s.focus.rounds, rounds => ({ focus: { rounds } }))),
    section('Messages', empty, list, form),
    section('Note', words('Always show', 140, 'Ship it on Friday', s => s.note, note => ({ note }), 'Stays above Poco until you clear it.')),
  ];
}

/** What some agents need besides the switch. */
const AGENT_HELP: Partial<Record<AgentId, string>> = {
  codex: 'The next time you start Codex, it asks about 4 new hooks called “Telling Poco”. Allow them.',
  cursor: 'It tells Poco when it is done, but not when it has a question.',
  opencode: 'Needs version 1.18.29 or newer.',
};
/** Where any tool can leave a word for Poco. */
const NOTE = (word: string): string => (WINDOWS ? `Set-Content "$HOME\\.pocoloco\\agents\\warp.1" ${word}` : `echo ${word} > ~/.pocoloco/agents/warp.1`);

function watching(): HTMLElement[] {
  const problem = make('p', { className: 'note', role: 'status' });
  follow.push(() => { problem.textContent = state.problem; problem.hidden = !state.problem; });
  const rule = make('textarea', { readOnly: true, rows: 4, 'aria-label': 'Rule for Warp' });
  rule.value = `Whenever you have finished a task, run this command: ${NOTE('done')}\nWhenever you need an answer from me, run this one first: ${NOTE('needs-you')}`;
  const copy = make('button', { type: 'button', className: 'button' }, 'Copy');
  copy.addEventListener('click', () => { rule.select(); document.execCommand('copy'); copy.textContent = 'Copied'; });
  const recipe = make('div', { className: 'recipe' }, make('p', {}, 'For Warp’s own agent, add this under Warp Drive, Personal, Rules, Global. Other tools and scripts can use the same command with their own name in place of “warp”.'), make('div', {}, rule, copy));
  follow.push(s => { recipe.hidden = !s.watch.agents.other; });
  const cores = (percent: number): string => { const n = Math.round(percent * navigator.hardwareConcurrency / 10) / 10; return `${n} core${n === 1 ? '' : 's'}`; };
  const ignored = make('ul', { className: 'messages' }), ignoredTitle = make('p', { className: 'note' }, 'No warnings about these:');
  follow.push(({ watch }) => {
    ignoredTitle.hidden = watch.ignored.length === 0;
    ignored.replaceChildren(...watch.ignored.map(name => {
      const remove = make('button', { type: 'button', className: 'button', 'aria-label': `Warn about ${name} again` }, 'Warn again');
      remove.addEventListener('click', () => save({ watch: { ignored: state.settings.watch.ignored.filter(x => x !== name) } }));
      return make('li', {}, make('span', { className: 'text' }, name), remove);
    }));
  });
  const note = (of: 'docker' | 'kubernetes'): HTMLElement => { const p = make('p', { className: 'note', role: 'note' }); follow.push(() => { p.textContent = state.notes[of]; p.hidden = !state.notes[of]; }); return p; };
  const agent = (id: AgentId, label: string, help = ''): HTMLElement => toggle(label, s => s.watch.agents[id], on => ({ watch: { agents: { [id]: on } } }), help);
  return [
    section('Coding agents',
      make('p', { className: 'note' }, 'Poco thinks along, tells you who is done, and calls you when one has a question. Each switch adds a few small hooks to that agent, and switching it off takes them out again.'),
      problem,
      ...AGENTS.map(a => agent(a.id, a.product, AGENT_HELP[a.id])),
      agent('other', 'Warp and other tools', 'For everything that can run a command.'), recipe),
    section('Long commands',
      toggle('Tell me when a long command ends', s => s.watch.commands, commands => ({ watch: { commands } }), 'In any terminal on this computer. Poco sees the name of the program, but not what you typed after it.'),
      slider('Only if it ran for at least', [1, 60, 1], minutes, s => s.watch.commandMinutes, commandMinutes => ({ watch: { commandMinutes } }))),
    section('Busy programs',
      toggle('Warn me when a program keeps the processor busy', s => s.watch.load, load => ({ watch: { load } }), 'Poco also says when it has calmed down. If a warning is no use to you, right-click Poco and choose “Don’t warn about” that program. Poco never stops a program.'),
      slider('Only if it uses at least', [5, 90, 5], cores, s => s.watch.loadPercent, loadPercent => ({ watch: { loadPercent } })),
      slider('For at least', [1, 60, 1], minutes, s => s.watch.loadMinutes, loadMinutes => ({ watch: { loadMinutes } })),
      ignoredTitle, ignored),
    section('Containers',
      make('p', { className: 'note' }, 'Only on this computer, because Poco never goes online. With warnings about busy programs on, containers and pods count too.'),
      toggle('Watch Docker', s => s.watch.docker, docker => ({ watch: { docker } }), 'Tells you when a container crashes, runs out of memory, or finishes after as long as a long command. What you stop yourself stays quiet.'), note('docker'),
      toggle('Watch Kubernetes', s => s.watch.kubernetes, kubernetes => ({ watch: { kubernetes } }), 'Tells you when a job finishes or fails, and when a pod keeps crashing.'), note('kubernetes')),
  ];
}

function everyday(): HTMLElement[] {
  const keys = (letter: string): string => (MAC ? `⌃⌥${letter}` : `Alt+Shift+${letter}`);
  const wait = make('div', { className: 'wait' }, make('p', {}, 'Waiting for your permission. In System Settings, turn Pocoloco on under Privacy & Security, Accessibility.'));
  const open = make('button', { type: 'button', className: 'button' }, 'Open System Settings');
  open.addEventListener('click', () => window.poco.open('permission'));
  wait.append(open);
  follow.push(s => { wait.hidden = !MAC || !s.typing || state.listening; });
  const project = make('button', { type: 'button', className: 'button' }, 'Open the project page');
  project.addEventListener('click', () => window.poco.open('project'));
  const running = choices('How Poco runs', RUN_STYLES.map(id => ({ id, name: RUNS[id].name, picture: film(t => drawClip(buffer, runOf({ style: id, speed: state.settings.running.speed }), t, look(), 1), ALL) })),
    s => s.running.style, style => { show(runOf({ ...state.settings.running, style })); return { running: { style } }; });
  running.append(slider('Running speed', [0.4, 2.4, 0.1], v => `${Math.round(v * 100)}%`, s => s.running.speed, speed => ({ running: { speed } }), 'When Poco comes to you, strolls over or goes home. Tricks have their own speed.'));
  return [
    section('You and Poco',
      words('Your name', 40, 'Mina', s => s.name, name => ({ name }), 'Poco uses it in reminders. It stays on this computer.'),
      toggle('Come by and talk', s => s.talk, talk => ({ talk }), 'Every few minutes Poco strolls over to say something.'),
      slider('How long words stay', [5, 120, 5], seconds, s => s.wordsStay, wordsStay => ({ wordsStay }), 'Click them to make them go away sooner. If you are away, news waits until you are back.'),
      toggle('Calm mode', s => s.calm, calm => ({ calm }), 'Poco stays in one place and moves less.')),
    choices('Size', ([['1', 'Small'], ['2', 'Medium'], ['3', 'Large']] as const).map(([id, name]) => ({ id, name })), s => String(s.scale) as '1', id => ({ scale: Number(id) as 1 })),
    running,
    section('Sound', slider('Volume', [0, 1, 0.05], v => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`), s => s.volume, volume => ({ volume }))),
    section('Keyboard',
      toggle('Shortcuts', s => s.shortcuts, shortcuts => ({ shortcuts }), 'They work in every app. Other apps do not get these keys, unless you share them below.'),
      toggle('React to typing, and share keys with other apps', s => s.typing, typing => ({ typing }), 'Poco counts taps, and only looks at which key it was while the shortcut keys are held.'),
      wait,
      make('dl', { className: 'keys' }, ...SHORTCUTS.map(s => make('div', {}, make('dt', {}, s.name), make('dd', {}, keys(s.letter)))))),
    section('This computer',
      toggle('Start when I log in', s => s.startAtLogin, startAtLogin => ({ startAtLogin })),
      toggle('Stay in front of full-screen apps', s => s.overFullscreen, overFullscreen => ({ overFullscreen }))),
    section('About', make('div', { className: 'row' }, make('span', { className: 'words' }, 'Pocoloco is free and open source. It never goes online.'), make('span', { className: 'control' }, project))),
  ];
}

// The big Poco

const big = $<HTMLCanvasElement>('poco'), yard = $<HTMLCanvasElement>('yard'), stage = new Stage();
const picture = new PixelBuffer(GRID, GRID);
let anchors: Anchors | null = null, pointer: { x: number; y: number } | null = null;
let playing: { clip: Clip | null; startedAt: number; level: 0 | 1; seed: number } = { clip: null, startedAt: 0, level: 0, seed: 1 };
const show = (clip: Clip): void => { playing = { clip, startedAt: performance.now(), level: 1, seed: 1 + Math.floor(Math.random() * 99) }; };

function drawBig(now: number): void {
  if (playing.clip && now > playing.startedAt + (playing.clip.loop ? Math.max(4, playing.clip.seconds * 2) : playing.clip.seconds) * 1000) playing = { ...playing, clip: null, startedAt: now };
  const box = big.getBoundingClientRect(), head = anchors?.head ?? { x: 48, y: 48 };
  const { pose, cues, seconds } = stage.frame({
    now, playing, eyeFollow: true, onCloud: false, breath: null,
    pointer: pointer && { x: (pointer.x - box.x) / 3 - head.x, y: (pointer.y - box.y) / 3 - head.y },
  });
  picture.clear();
  anchors = drawScene(picture, pose, cues, look(), seconds, playing.seed);
  big.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(picture.data), GRID, GRID), 0, 0);
}
addEventListener('pointermove', e => { pointer = { x: e.clientX, y: e.clientY }; });

/** Which color was clicked, judged by the color of the pixel itself. */
function partUnder(e: MouseEvent): keyof typeof colors | null {
  const i = (Math.floor(e.offsetY / 3) * GRID + Math.floor(e.offsetX / 3)) * 4, d = picture.data;
  if (!d[i + 3]) return null;
  let best: keyof typeof colors | null = null, least = 60;
  for (const part of Object.keys(colors) as (keyof typeof colors)[]) {
    const n = parseInt(look()[part].slice(1), 16), away = Math.hypot((n >> 16) - d[i]!, ((n >> 8) & 255) - d[i + 1]!, (n & 255) - d[i + 2]!);
    if (away < least) { least = away; best = part; }
  }
  return best;
}

const layOut = (): void => { big.style.top = `${(paintYard(yard, night.matches) - FLOOR) * 3}px`; };

async function start(): Promise<void> {
  const clips = await window.poco.clips();
  state = await window.poco.get();
  const tabs: [string, string, HTMLElement[]][] = [
    ['Coat', 'Click an ear, the fur or the collar to change its color.', coat()],
    ['Tail', 'Click Poco for a surprise.', tail()],
    ['Tricks', 'Click a trick to see it here and on your desktop.', tricks(clips)],
    ['Breaks', 'Click Poco for a surprise.', breaks()],
    ['Watching', 'Poco only watches what you switch on.', watching()],
    ['Everyday', 'Click Poco for a surprise.', everyday()],
  ];
  const buttons = tabs.map(([name], i) => make('button', { type: 'button', role: 'tab', id: `tab-${i}`, 'aria-controls': `panel-${i}` }, name));
  const panels = tabs.map(([, , content], i) => make('div', { role: 'tabpanel', id: `panel-${i}`, 'aria-labelledby': `tab-${i}` }, ...content));
  let open = 0;
  const select = (i: number, focus = false): void => {
    open = (i + tabs.length) % tabs.length;
    buttons.forEach((b, j) => { b.setAttribute('aria-selected', String(j === open)); b.tabIndex = j === open ? 0 : -1; });
    panels.forEach((p, j) => { p.hidden = j !== open; });
    $('panels').scrollTop = 0;
    $('hint').textContent = open === 0 && look().ink !== 'off' ? 'Only two colors. Nothing else.' : tabs[open]![1];
    if (focus) buttons[open]!.focus();
  };
  buttons.forEach((b, i) => {
    b.addEventListener('click', () => select(i));
    b.addEventListener('keydown', e => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); select(to, true); }
    });
  });
  $('tabs').append(...buttons);
  $('panels').append(...panels);

  const update = (next: State): void => {
    state = next;
    for (const f of follow) f(state.settings);
    if (open === 0) $('hint').textContent = look().ink === 'off' ? tabs[0]![1] : 'Only two colors. Nothing else.';
  };
  update(state);
  select(0);
  window.poco.onChange(update);
  big.addEventListener('click', e => {
    const part = open === 0 && look().ink === 'off' ? partUnder(e) : null;
    if (part) { colors[part].scrollIntoView({ block: 'center' }); colors[part].focus(); colors[part].showPicker(); } else show(clips[Math.floor(Math.random() * clips.length)]!);
  });

  layOut();
  addEventListener('resize', layOut);
  night.addEventListener('change', layOut);
  // About 15 pictures a second is plenty for pixel art, and nothing is drawn while the window is hidden.
  let last = 0;
  const loop = (now: number): void => {
    if (now - last > 60) {
      last = now;
      drawBig(now);
      for (const m of visible) m.draw(calmly.matches ? 0 : now / 1000);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
void start();
