import { analyze } from '../src/lib/theory.js';
import { analyzeInKey } from '../src/lib/roman.js';

/* ---------- 1. 和弦识别 ---------- */
const cases = [
  [[60, 64, 67], 'C'],
  [[60, 63, 67], 'Cm'],
  [[60, 63, 66], 'Cdim'],
  [[60, 64, 68], 'Caug'],
  [[60, 65, 67], 'Csus4'],
  [[60, 62, 67], 'Csus2'],
  [[60, 64, 67, 71], 'Cmaj7'],
  [[60, 64, 67, 70], 'C7'],
  [[60, 63, 67, 70], 'Cm7'],
  [[60, 63, 67, 71], 'CmMaj7'],
  [[60, 63, 66, 70], 'Cm7♭5'],
  [[60, 63, 66, 69], 'Cdim7'],
  [[60, 64, 67, 71, 74], 'Cmaj9'],
  [[60, 64, 67, 70, 74], 'C9'],
  [[60, 64, 67, 69], 'C6'],
  [[60, 64, 67, 74], 'Cadd9'],
  [[52, 64, 67, 60], 'C/E'],
  [[55, 59, 62, 65], 'G7'],
  [[59, 62, 65, 69], 'Bm7♭5'],
  [[48, 52, 55, 59], 'Cmaj7'],
  [[60, 64, 70], 'C7'],          // 省略五音 -> 模糊
  [[60, 67], null],              // 五度
  [[60], null],                  // 单音
];

let pass = 0, fail = 0;
const line = (ok, text) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`);
  if (ok) pass++; else fail++;
};

console.log('== 和弦识别 ==');
for (const [notes, expect] of cases) {
  const r = analyze(notes);
  const got = r.type === 'chord' ? r.primary.name : `(${r.type}) ${r.name ?? ''}`;
  const ok = expect === null ? true : got === expect;
  const alts = r.type === 'chord' ? r.alternatives.map((a) => a.name).join(', ') : '';
  line(ok, `${JSON.stringify(notes).padEnd(24)} -> ${got.padEnd(12)} ${expect ? `期望 ${expect}` : ''}${alts ? `  | 其它: ${alts}` : ''}`);
}

/* ---------- 2. 调内级数 / 转位 ---------- */
const K_C = { tonic: 0, mode: 'major' };
const K_a = { tonic: 9, mode: 'minor' };

const romanCases = [
  // C 大调
  [[60, 64, 67], K_C, 'I', 'C 大调主三和弦'],
  [[50, 53, 57], K_C, 'ii', 'ii'],
  [[52, 55, 59], K_C, 'iii', 'iii'],
  [[53, 57, 60], K_C, 'IV', 'IV'],
  [[55, 59, 62], K_C, 'V', 'V'],
  [[57, 60, 64], K_C, 'vi', 'vi'],
  [[59, 62, 65], K_C, 'vii°', 'vii°'],
  [[55, 59, 62, 65], K_C, 'V7', 'G7 原位'],
  [[59, 62, 65, 67], K_C, 'V65', 'G7/B 一转'],
  [[62, 65, 67, 71], K_C, 'V43', 'G7/D 二转'],
  [[65, 67, 71, 74], K_C, 'V42', 'G7/F 三转'],
  [[52, 60, 64, 67], K_C, 'I6', 'C/E 一转'],
  [[55, 60, 64, 67], K_C, 'I64', 'C/G 二转'],
  [[59, 62, 65, 69], K_C, 'viiø7', 'Bm7♭5 = viiø7'],
  [[50, 54, 57, 60], K_C, 'II7', 'D7 = V/V（性质不符）'],

  // a 小调（自然 + 和声合并音阶）
  [[57, 60, 64], K_a, 'i', 'i'],
  [[59, 62, 65], K_a, 'ii°', 'ii°'],
  [[60, 64, 67], K_a, '♭III', '♭III'],
  [[50, 53, 57], K_a, 'iv', 'iv'],
  [[52, 55, 59], K_a, 'v', 'v 自然小调'],
  [[53, 57, 60], K_a, '♭VI', '♭VI'],
  [[55, 59, 62], K_a, '♭VII', '♭VII'],
  [[52, 56, 59], K_a, 'V', 'V 和声小调'],
  [[56, 59, 62], K_a, 'vii°', 'vii° 和声小调'],
  [[52, 56, 59, 62], K_a, 'V7', 'V7 和声小调'],
  [[56, 59, 62, 64], K_a, 'V65', 'V65 和声小调'],
  [[60, 64, 69], K_a, 'i6', 'Am/C 一转'],
];

console.log('\n== 调内级数 / 转位 ==');
for (const [notes, key, expect, desc] of romanCases) {
  const r = analyze(notes);
  const got = r.type === 'chord' ? analyzeInKey(r.primary, key).roman : `(${r.type})`;
  line(got === expect, `${JSON.stringify(notes).padEnd(24)} ${got.padEnd(8)} 期望 ${expect.padEnd(8)} ${desc}`);
}

/* ---------- 3. 和声小调标注 ---------- */
console.log('\n== 和声小调标注（a 小调）==');
const hmCases = [
  [[52, 56, 59], true, 'V  含导音 G♯'],
  [[56, 59, 62], true, 'vii° 根音即导音'],
  [[52, 55, 59], false, 'v  自然小调'],
  [[55, 59, 62], false, '♭VII 自然小调'],
  [[57, 60, 64], false, 'i'],
];
for (const [notes, expect, desc] of hmCases) {
  const r = analyze(notes);
  const info = analyzeInKey(r.primary, K_a);
  const got = info.harmonicMinor;
  line(got === expect, `${info.roman.padEnd(6)} 和声小调=${String(got).padEnd(5)} 期望 ${String(expect).padEnd(5)} ${desc}`);
}

console.log(`\n通过 ${pass} / ${pass + fail}`);
process.exit(fail ? 1 : 0);
