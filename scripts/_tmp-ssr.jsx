// 临时冒烟：把组件渲染成静态 HTML，检查改版后的结构
import { renderToStaticMarkup } from 'react-dom/server';
import App from '../src/App.jsx';
import Visualizer from '../src/components/Visualizer.jsx';
import { keyboardOffset } from '../src/components/Piano.jsx';

const count = (s, re) => (s.match(re) || []).length;

const viz = renderToStaticMarkup(
  <Visualizer tonic={0} mode="major" useFlat={false} sound={false} startOctave={4} />
);
const aMinor = renderToStaticMarkup(
  <Visualizer tonic={9} mode="minor" useFlat sound={false} startOctave={4} />
);
const appHtml = renderToStaticMarkup(<App />);

const cases = [
  ['共用左栏存在', count(appHtml, /class="rail"/g), 1],
  ['左栏含五度圈', count(appHtml, /cof__svg/g), 1],
  ['大调扇区 12 个', count(appHtml, /cof__seg--major/g), 12],
  ['小调扇区 12 个', count(appHtml, /cof__seg--minor/g), 12],
  ['选中态唯一', count(appHtml, /is-selected/g), 1],
  ['顶部已无「调」下拉（仅剩起始八度）', count(appHtml, /<select/g), 1],
  ['模块专属控件在 stage 内', count(appHtml, /stage__ctl/g), 1],
  ['识别页琴键 36 个（三八度）', count(appHtml, /class="pkey /g), 36],
  ['识别页白键 21 个', count(appHtml, /pkey--white/g), 21],
  ['可视化：三个八度 36 键', count(viz, /class="pkey /g), 36],
  ['可视化：白键 21 个', count(viz, /pkey--white/g), 21],
  ['可视化：C 大调调内高亮 21 键（3 个八度各 7 音）', count(viz, /is-scale/g), 21],
  ['可视化：未选和弦时无和弦高亮', count(viz, /is-chord/g), 0],
  ['可视化：顺阶和弦 14 张', count(viz, /class="dcard"/g), 14],
  ['可视化：下拉 2 个', count(viz, /<select/g), 2],
  ['小调（降号）调内高亮 24 键（8 音 × 3 八度）', count(aMinor, /is-scale/g), 24],
  ['小调含 ♭III 卡片', aMinor.includes('♭III'), true],
  ['标签页 2 个', count(appHtml, /class="tab(?:"| )/g), 2],
];

// 键盘映射逐一校验（不能放在 SSR 断言里，单独跑）
const codes = [
  ['KeyZ', false, 0],
  ['KeyM', false, 11],
  ['KeyQ', false, 12],
  ['KeyU', false, 23],
  ['KeyQ', true, 24],
  ['KeyU', true, 35],
  ['Digit2', true, 25],
  ['KeyA', false, -1],
];
for (const [code, shift, want] of codes) {
  const got = keyboardOffset(code, shift);
  cases.push([`keyboardOffset(${code}${shift ? ',shift' : ''}) = ${want}`, got, want]);
}

let fail = 0;
for (const [name, got, want] of cases) {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  got=${got} want=${want}`);
}
console.log(`\n${cases.length - fail} / ${cases.length} 通过`);
if (fail) process.exitCode = 1;
