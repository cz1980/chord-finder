// 临时校验：顺阶和弦生成结果
import { diatonicChords } from '../src/lib/diatonic.js';

for (const [tonic, mode, label] of [
  [0, 'major', 'C 大调'],
  [9, 'minor', 'A 小调'],
  [7, 'major', 'G 大调'],
  [3, 'minor', 'E♭ 小调'],
]) {
  const { triads, sevenths } = diatonicChords(tonic, mode, false);
  console.log(`\n== ${label} ==`);
  console.log(' 三和弦:', triads.map((c) => `${c.roman}=${c.name}(${c.noteNames.join('-')})`).join('  '));
  console.log(' 七和弦:', sevenths.map((c) => `${c.roman}=${c.name}(${c.noteNames.join('-')})`).join('  '));
  const bad = [...triads, ...sevenths].filter((c) => !c.roman || c.roman === '?');
  if (bad.length) console.log('  !! 级数异常:', bad.map((c) => c.name));
}
