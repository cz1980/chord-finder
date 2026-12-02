/**
 * 调内级数分析：罗马数字级数 + 转位标记
 *
 * 与 theory.js 的关系：theory.js 只负责「这是什么和弦」，本模块负责
 * 「这个和弦在用户指定的调里是第几级、第几转位」。后者只读取前者的结果
 * （rootPc / intervals / suffix / inversion），不参与识别，互不干扰。
 */

import { pc, pcName } from './theory.js';

/* ------------------------------------------------------------------ *
 * 音阶定义
 *
 * semi = 相对主音的半音数，deg = 级数(1..7)，acc = 相对「大调音阶」的变音记号。
 * 例：a 小调的 ♭3 级 = C（相对 A 为 3 个半音），记作 ♭III。
 *
 * 小调使用「自然小调 + 和声小调」的合并音阶 —— 七级音同时保留 ♭7 与 ♮7：
 *   a 小调 = A B C D E F G G#   （semi: 0 2 3 5 7 8 10 11，共 8 个音）
 * 因此一张表里七级出现两次：10 → ♭VII，11 → vii°。
 * ------------------------------------------------------------------ */
const SCALES = {
  major: [
    { semi: 0, deg: 1, acc: '' },
    { semi: 2, deg: 2, acc: '' },
    { semi: 4, deg: 3, acc: '' },
    { semi: 5, deg: 4, acc: '' },
    { semi: 7, deg: 5, acc: '' },
    { semi: 9, deg: 6, acc: '' },
    { semi: 11, deg: 7, acc: '' },
  ],
  minor: [
    { semi: 0, deg: 1, acc: '' },
    { semi: 2, deg: 2, acc: '' },
    { semi: 3, deg: 3, acc: '♭' },
    { semi: 5, deg: 4, acc: '' },
    { semi: 7, deg: 5, acc: '' },
    { semi: 8, deg: 6, acc: '♭' },
    { semi: 10, deg: 7, acc: '♭' }, // 自然小调的 ♭7
    { semi: 11, deg: 7, acc: '' },  // 和声小调的 ♮7（导音）
  ],
};

/** 各调内「自然音三和弦」应有的性质（用于提示性质不符/离调） */
const DIATONIC_QUALITY = {
  major: { 0: ['maj'], 2: ['min'], 4: ['min'], 5: ['maj'], 7: ['maj'], 9: ['min'], 11: ['dim'] },
  minor: {
    0: ['min'], 2: ['dim'], 3: ['maj', 'aug'], 5: ['min'],
    7: ['min', 'maj'], 8: ['maj'], 10: ['maj'], 11: ['dim'],
  },
};

const ROMAN_UPPER = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const ROMAN_LOWER = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];

/** 性质 -> 罗马数字后缀符号 */
const QUALITY_SYMBOL = { maj: '', min: '', dim: '°', aug: '+', sus: 'sus', null: '' };
const QUALITY_CN = { maj: '大三', min: '小三', dim: '减三', aug: '增三', sus: '挂留', null: '（无三音）' };

/* ------------------------------------------------------------------ *
 * 转位标记（figured bass 简写）
 *
 * 重要：这里的 6 / 64 / 65 / 43 / 42 是「转位固定标记」，表示的是
 * 低音上方各和弦音相对低音的音程简写，**不是**「六和弦」的意思。
 *   · V6  = V 的第一转位（低音是三音）—— 与 C6（大三和弦加六音）毫无关系；
 *   · V64 = V 的第二转位（低音是五音）；
 *   · V65 / V43 / V42 = 属七和弦的一/二/三转位。
 * 判断顺序必须是：先看和弦是三和弦还是七和弦，再按低音在和弦中的位置取标记。
 * 同一个低音 B：三和弦 G-B-D 是 V6，七和弦 G-B-D-F 是 V65，不能混用。
 * ------------------------------------------------------------------ */
const TRIAD_FIGURE = ['', '6', '64'];          // 原位 / 一转 / 二转
const SEVENTH_FIGURE = ['7', '65', '43', '42']; // 原位 / 一转 / 二转 / 三转

const FIGURE_CN = {
  '': '原位',
  '7': '原位（七音在低音上方）',
  '6': '第一转位（三音在低音）',
  '64': '第二转位（五音在低音）',
  '65': '第一转位（三音在低音）',
  '43': '第二转位（五音在低音）',
  '42': '第三转位（七音在低音）',
};

/**
 * 后缀 -> { shape, quality }。shape 决定用哪套转位标记，quality 决定大小写与符号。
 * 未在表中的后缀走 deriveClass() 兜底。
 */
const SUFFIX_CLASS = {
  '': { shape: 'triad', quality: 'maj' },
  m: { shape: 'triad', quality: 'min' },
  dim: { shape: 'triad', quality: 'dim' },
  aug: { shape: 'triad', quality: 'aug' },
  sus4: { shape: 'triad', quality: 'sus' },
  sus2: { shape: 'triad', quality: 'sus' },
  5: { shape: 'other', quality: null },
  maj7: { shape: 'seventh', quality: 'maj' },
  7: { shape: 'seventh', quality: 'maj' },
  m7: { shape: 'seventh', quality: 'min' },
  mMaj7: { shape: 'seventh', quality: 'min' },
  'm7♭5': { shape: 'seventh', quality: 'dim', symbol: 'ø' }, // 半减七：ø
  dim7: { shape: 'seventh', quality: 'dim' },
  '7♭5': { shape: 'seventh', quality: 'maj' },
  '7♯5': { shape: 'seventh', quality: 'aug' },
  'maj7♯5': { shape: 'seventh', quality: 'aug' },
  '7sus4': { shape: 'seventh', quality: 'sus' },
  6: { shape: 'other', quality: 'maj' },
  m6: { shape: 'other', quality: 'min' },
  add9: { shape: 'other', quality: 'maj' },
  'm(add9)': { shape: 'other', quality: 'min' },
  maj9: { shape: 'other', quality: 'maj' },
  9: { shape: 'other', quality: 'maj' },
  m9: { shape: 'other', quality: 'min' },
  '6/9': { shape: 'other', quality: 'maj' },
  11: { shape: 'other', quality: 'maj' },
  m11: { shape: 'other', quality: 'min' },
  13: { shape: 'other', quality: 'maj' },
  m13: { shape: 'other', quality: 'min' },
};

/** 兜底：从音程集合推断三和弦性质 */
function deriveQuality(iv) {
  const third = iv.includes(4) ? 4 : iv.includes(3) ? 3 : null;
  const fifth = iv.includes(7) ? 7 : iv.includes(6) ? 6 : iv.includes(8) ? 8 : null;
  if (third === 4 && fifth === 7) return 'maj';
  if (third === 3 && fifth === 7) return 'min';
  if (third === 3 && fifth === 6) return 'dim';
  if (third === 4 && fifth === 8) return 'aug';
  if (third === 4 && fifth === 6) return 'maj'; // 属七降五
  if (third === null && fifth === 7) return 'sus';
  return null;
}

/** 七和弦性质：含小七/大七音，或减三+减七音（dim7 的 9 = ♭♭7） */
const hasSeventh = (iv, quality) =>
  iv.includes(10) || iv.includes(11) || (quality === 'dim' && iv.includes(9));

/**
 * 判断顺序第一步：先判和弦是三和弦 / 七和弦 / 其他。
 * @returns { shape, quality, symbol, figureFamily, isSeventh }
 */
export function classifyChord(chord) {
  const iv = chord.intervals || [];
  const cls = SUFFIX_CLASS[chord.suffix] || (() => {
    const quality = deriveQuality(iv);
    return { shape: iv.length === 3 ? 'triad' : hasSeventh(iv, quality) ? 'seventh' : 'other', quality };
  })();

  const isSeventh = cls.shape === 'seventh' || (cls.shape === 'other' && hasSeventh(iv, cls.quality));
  return {
    shape: cls.shape,
    quality: cls.quality,
    symbol: cls.symbol ?? QUALITY_SYMBOL[cls.quality ?? 'null'] ?? '',
    // 九/十一/十三和弦含七音，转位标记沿用七和弦那套
    figureFamily: isSeventh ? 'seventh' : 'triad',
    isSeventh,
  };
}

const figureFor = (family, idx) =>
  (family === 'seventh' ? SEVENTH_FIGURE : TRIAD_FIGURE)[idx];

function renderRoman(deg, quality, symbol) {
  const upper = quality === 'maj' || quality === 'aug' || quality === 'sus' || quality == null;
  const base = (upper ? ROMAN_UPPER : ROMAN_LOWER)[deg - 1] ?? '?';
  const sym = symbol !== undefined ? symbol : QUALITY_SYMBOL[quality ?? 'null'] ?? '';
  return `${base}${sym}`;
}

/** 拼出「级数 + 转位标记」的完整记号 */
function buildRoman(acc, deg, cls, inv) {
  const numeral = `${acc}${renderRoman(deg, cls.quality, cls.symbol)}`;
  const figure = inv >= 0 ? figureFor(cls.figureFamily, inv) : undefined;
  return {
    numeral,
    figure: figure ?? null,
    roman: figure ? `${numeral}${figure}` : numeral,
  };
}

/**
 * 分析一个已识别和弦在指定调内的级数与转位
 * @param {object} chord theory.js 产出的 chord（primary / alternatives 里的对象）
 * @param {{tonic:number, mode:'major'|'minor', useFlat?:boolean}} keyCtx
 */
export function analyzeInKey(chord, { tonic = 0, mode = 'major', useFlat = false } = {}) {
  if (!chord) return null;

  const scale = SCALES[mode] || SCALES.major;
  const scalePcs = new Set(scale.map((d) => pc(d.semi + tonic)));
  const cls = classifyChord(chord);
  const inv = chord.inversion; // -1 = 低音不是和弦音
  const rel = pc(chord.rootPc - tonic);
  const entry = scale.find((d) => d.semi === rel);

  const outOfKeyTones = chord.chordTonePcs
    .filter((p) => !scalePcs.has(p))
    .map((p) => pcName(p, useFlat));

  // 小调特征音：含 ♮7（导音）即来自和声小调 —— 覆盖 V（导音为三音）、vii°（导音为根音）、III+
  const harmonicMinor = mode === 'minor' && chord.chordTonePcs.some((p) => pc(p - tonic) === 11);

  const finalize = (extra) => ({
    ...cls,
    inversion: inv,
    inversionLabel: chord.inversionLabel,
    bassName: inv > 0 ? pcName(chord.chordTonePcs[inv], useFlat) : null,
    harmonicMinor,
    outOfKeyTones,
    slash: extra.roman ? `${extra.roman} (${chord.name})` : null,
    figureCn: extra.figure ? FIGURE_CN[extra.figure] ?? null : null,
    ...extra,
  });

  // ---- 调外：根音不在音阶内 ----
  if (!entry) {
    // 半音相邻的音级可解释为借用和弦（♯IV、♭VI…）
    const sharp = scale.find((d) => pc(rel - d.semi) === 1);
    const flat = scale.find((d) => pc(d.semi - rel) === 1);
    const src = sharp || flat;
    const built = src
      ? buildRoman(sharp ? '♯' : '♭', src.deg, cls, inv)
      : { numeral: null, figure: null, roman: null };

    return finalize({
      ...built,
      inKey: false,
      borrowed: !!src,
      degree: src ? src.deg : null,
      accidental: src ? (sharp ? '♯' : '♭') : '',
      degreeText: src ? `${sharp ? '♯' : '♭'}${src.deg}` : null,
      expected: [],
      expectedText: '',
      mismatch: false,
      reason: src ? '根音不在音阶内，按邻近音级解释为借用和弦' : '根音不在该调音阶内，无法定级',
    });
  }

  // ---- 调内 ----
  const built = buildRoman(entry.acc, entry.deg, cls, inv);
  const expectedQ = (DIATONIC_QUALITY[mode] || {})[entry.semi] || [];
  const expected = expectedQ.map((q) => `${entry.acc}${renderRoman(entry.deg, q)}`);

  return finalize({
    ...built,
    inKey: true,
    borrowed: false,
    degree: entry.deg,
    accidental: entry.acc,
    degreeText: `${entry.acc}${entry.deg}`,
    expected,
    expectedText: expected.join(' / '),
    mismatch: expectedQ.length > 0 && !expectedQ.includes(cls.quality),
    reason: null,
  });
}

/** 某音在调内的级数（单音用） */
export function degreeOf(p, { tonic = 0, mode = 'major', useFlat = false } = {}) {
  const scale = SCALES[mode] || SCALES.major;
  const rel = pc(p - tonic);
  const e = scale.find((d) => d.semi === rel);
  if (!e) return { inKey: false, label: null };
  return {
    inKey: true,
    degree: e.deg,
    accidental: e.acc,
    label: `${e.acc}${e.deg}`,
    roman: `${e.acc}${ROMAN_UPPER[e.deg - 1]}`,
    scalePcs: scale.map((d) => pc(d.semi + tonic)),
  };
}

/** 调内音阶（含小调合并音阶的全部音） */
export function scaleOf(tonic, mode, useFlat = false) {
  return (SCALES[mode] || SCALES.major).map((d) => ({
    ...d,
    pcValue: pc(d.semi + tonic),
    name: pcName(pc(d.semi + tonic), useFlat),
  }));
}

export const MODE_LABEL = { major: '大调', minor: '小调' };
export { SCALES, DIATONIC_QUALITY, FIGURE_CN, TRIAD_FIGURE, SEVENTH_FIGURE, QUALITY_CN };
