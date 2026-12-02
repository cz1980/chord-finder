/**
 * 顺阶和弦（diatonic chords）
 *
 * 思路：在指定调的音阶内「隔一音叠置」取音，得到每个级数上的三和弦 / 七和弦，
 * 再回查 theory.js 的模板库拿后缀与中文名，最后复用 roman.js 求罗马数字级数记号。
 * 因此顺阶和弦的性质永远由音阶本身决定，不会与识别引擎的判定冲突。
 *
 * 小调使用自然小调（Aeolian）生成 —— 这是「顺阶和弦」的通行口径；
 * 若需要和声小调的 V / vii°，用自定义和弦控件单独选即可。
 */

import { pc, pcName, TEMPLATES } from './theory.js';
import { analyzeInKey } from './roman.js';

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];

const STEPS = { major: MAJOR_STEPS, minor: MINOR_STEPS };

/** 音程集合 -> 模板（长度与每一项都必须相等） */
function findTemplate(iv) {
  return (
    TEMPLATES.find((t) => t.iv.length === iv.length && t.iv.every((v, i) => v === iv[i])) || null
  );
}

function build(tonic, steps, size, mode, useFlat) {
  const out = [];
  for (let d = 0; d < 7; d++) {
    const semis = [];
    for (let k = 0; k < size; k++) {
      const j = d + 2 * k; // 每次向上叠一个三度
      semis.push(steps[j % 7] + Math.floor(j / 7) * 12);
    }
    const iv = semis.map((s) => s - semis[0]);
    const tpl = findTemplate(iv);
    if (!tpl) continue; // 兜底：模板库未覆盖时跳过

    const rootPc = pc(tonic + semis[0]);
    const pcs = iv.map((i) => pc(rootPc + i));
    const name = `${pcName(rootPc, useFlat)}${tpl.suffix}`;
    const info = analyzeInKey(
      { rootPc, intervals: iv, suffix: tpl.suffix, inversion: 0, chordTonePcs: pcs, name },
      { tonic, mode, useFlat }
    );

    // 级数记号：三和弦直接用罗马数字（已含 ° 等性质符号）；
    // 七和弦补上七音性质，区分 Imaj7（大七）与 V7（属七）
    const numeral = info?.numeral ?? String(d + 1);
    const roman = size === 4 ? `${numeral}${tpl.suffix === 'maj7' ? 'maj7' : '7'}` : numeral;

    out.push({
      id: `${d}-${size}`,
      degree: d + 1,
      rootPc,
      iv,
      pcs,
      name,
      suffix: tpl.suffix,
      cn: tpl.cn,
      rootName: pcName(rootPc, useFlat),
      noteNames: pcs.map((p) => pcName(p, useFlat)),
      roman,
      figure: info?.roman ?? roman, // 古典转位记法，用于 tooltip
      degreeText: info?.degreeText ?? String(d + 1),
    });
  }
  return out;
}

/**
 * @param {number} tonic 主音音级 0=C
 * @param {'major'|'minor'} mode
 * @param {boolean} useFlat
 * @returns {{triads: object[], sevenths: object[]}}
 */
export function diatonicChords(tonic, mode = 'major', useFlat = false) {
  const steps = STEPS[mode] || MAJOR_STEPS;
  return {
    triads: build(tonic, steps, 3, mode, useFlat),
    sevenths: build(tonic, steps, 4, mode, useFlat),
  };
}

export { MAJOR_STEPS, MINOR_STEPS };
