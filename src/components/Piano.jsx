import { midiToLabel, midiToName, pc } from '../lib/theory.js';

const BLACK_PCS = [1, 3, 6, 8, 10];

/**
 * 电脑键盘映射：index = 相对起始音的半音序号（0..35，共三个八度）
 *   0-11  下排字母 Z S X D C…（第一八度）
 *   12-23 上排字母 Q 2 W 3 E…（第二八度）
 *   24-35 上排字母 + Shift（第三八度）
 * 物理键位用 KeyboardEvent.code 匹配，因此与键盘布局/输入法无关，
 * 且 Shift 不会改变 code（Shift+2 仍是 Digit2）。
 */
const CODE_LOWER = [
  'KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV',
  'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM',
];
const CODE_UPPER = [
  'KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR',
  'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU',
];

/** 键面上显示的字母（与 CODE_* 一一对应，前 12 下排 / 中间 12 上排 / 后 12 上排+Shift） */
const LABEL_LOWER = ['z', 's', 'x', 'd', 'c', 'v', 'g', 'b', 'h', 'n', 'j', 'm'];
const LABEL_UPPER = ['q', '2', 'w', '3', 'e', 'r', '5', 't', '6', 'y', '7', 'u'];

/** 三个八度共 36 个半音的电脑键标签（空闲位置为 ''） */
export const KEY_CAPS = [
  ...LABEL_LOWER,
  ...LABEL_UPPER,
  ...LABEL_UPPER.map((c) => `⇧${c}`),
];

/**
 * 键盘事件 -> 相对起始音的半音序号；不在映射内返回 -1。
 * @param {string} code KeyboardEvent.code
 * @param {boolean} shiftKey 是否按住 Shift（= 第三八度）
 */
export function keyboardOffset(code, shiftKey = false) {
  const lower = CODE_LOWER.indexOf(code);
  if (lower >= 0) return lower;
  const upper = CODE_UPPER.indexOf(code);
  if (upper < 0) return -1;
  return 12 + upper + (shiftKey ? 12 : 0);
}

const EMPTY = new Set();

/** 两个模块共用的默认键宽，保证键盘外观一致（按三个八度 21 个白键定尺寸） */
export const DEFAULT_KEY_WIDTH = 'clamp(24px, 2.3vw, 30px)';

/**
 * 高亮按「具体 MIDI 音高」而非音级匹配，因此一个和弦只点亮一组音，
 * 不会把键盘上所有同名音都点亮。
 *
 * 状态互斥：调用方传入 scaleMidis 时不应再传 chordMidis，反之亦然
 * （可视化音阶时清掉和弦高亮，可视化和弦时清掉音阶高亮）。
 *
 * @param {number[]} [scaleMidis] 调内音阶（可跨多个八度）
 * @param {number[]} [chordMidis] 和弦音（一组原位和弦）
 * @param {number|null} [rootMidi] 和弦根音
 * @param {Map<number,string>} [degreeMap] 音阶音的级数标签（如 ♭3）
 */
export default function Piano({
  startOctave,
  octaves = 3,
  extraKeys = 0,
  keyWidth = DEFAULT_KEY_WIDTH,
  pressed,
  onToggle,
  useFlat,
  scaleMidis,
  chordMidis,
  rootMidi,
  degreeMap,
  showCaps = true,
}) {
  const whiteKeys = [];
  const blackKeys = [];

  // 从起始 C 起连续取 octaves*12 + extraKeys 个半音，
  // 黑键定位用「左侧白键序号」推算，因此任意跨度都成立
  const base = (startOctave + 1) * 12;
  const total = octaves * 12 + extraKeys;
  let whiteCount = 0;
  for (let s = 0; s < total; s++) {
    const midi = base + s;
    const pcv = pc(midi);
    if (BLACK_PCS.includes(pcv)) {
      blackKeys.push({ midi, pc: pcv, whiteIdx: whiteCount - 1 });
    } else {
      whiteKeys.push({ midi, pc: pcv, whiteIdx: whiteCount });
      whiteCount++;
    }
  }

  const capOf = (midi) => KEY_CAPS[midi - base] || '';
  const set = pressed || EMPTY;
  const scale = scaleMidis && scaleMidis.length ? new Set(scaleMidis) : null;
  const chord = chordMidis && chordMidis.length ? new Set(chordMidis) : null;

  const renderKey = (k, isBlack) => {
    const down = set.has(k.midi);
    const inScale = scale ? scale.has(k.midi) : false;
    const inChord = chord ? chord.has(k.midi) : false;
    const isRoot = rootMidi != null && rootMidi === k.midi;
    // 级数标签只跟着音阶高亮出现
    const degree = inScale && degreeMap ? degreeMap.get(k.pc) : undefined;

    const cls = [
      'pkey',
      isBlack ? 'pkey--black' : 'pkey--white',
      inScale ? 'is-scale' : '',
      inChord ? 'is-chord' : '',
      isRoot ? 'is-root' : '',
      down ? 'is-down' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const style = isBlack
      ? { left: `calc(var(--wk) * ${k.whiteIdx + 1} - var(--wk) * 0.31)` }
      : undefined;

    return (
      <button
        key={k.midi}
        type="button"
        className={cls}
        style={style}
        aria-pressed={down}
        aria-label={midiToLabel(k.midi, useFlat)}
        onClick={() => onToggle?.(k.midi)}
      >
        {degree && <span className="pkey__deg">{degree}</span>}
        {showCaps && <span className="pkey__cap">{capOf(k.midi)}</span>}
        <span className="pkey__note">{midiToName(k.midi, useFlat)}</span>
      </button>
    );
  };

  return (
    <div
      className="piano"
      style={{ '--wk': keyWidth, '--wcount': whiteKeys.length }}
    >
      <div className="piano__bed">
        {whiteKeys.map((k) => renderKey(k, false))}
        {blackKeys.map((k) => renderKey(k, true))}
      </div>
    </div>
  );
}
