# 和弦识别核心算法技术文档

> 对象：`D:\chord-finder` 项目的和弦识别引擎
> 目的：① 精确描述现有实现（以源码实际行为为准）；② 给出迁移到**符号化乐谱**（MusicXML / MIDI / ABC）场景的可落地方案。
> 阅读前提：本文的公式、常量与模板数量均与 `src/lib/theory.js` 逐字一致；关于这些权重的**实际效力**，以 4.7 的复核结论为准（公式存在 ≠ 每项都真正参与比较）。凡与代码注释不符之处，以**代码行为**为准，并在正文中显式标出。

---

## 一、算法定位与设计取舍

### 1.1 一句话概括

把一小组同时按下的 MIDI 音高折叠成**音级集合（pitch-class set）**，对 12 个候选根音 × 29 个和弦模板做**穷举集合匹配**，用**加权打分排序**选出主候选，再用「最低音在和弦中的位置」推断**转位 / slash 记法**；完全匹配失败时退化为**子集/超集模糊匹配**。

四个关键词：

| 环节 | 手法 | 实现位置 |
| --- | --- | --- |
| 表示 | 音级集合（mod 12，丢失八度与排列） | `pc()` / `pcs`（`theory.js:15,125`） |
| 匹配 | 12 根音 × 29 模板穷举 + 集合相等判定 | `analyze()` 主循环（`theory.js:162-179`） |
| 排序 | `size*1000 + rootIsBass*50 + bassInChord*10 - rank` | `score()`（`theory.js:181-186`） |
| 转位 | 最低音相对根音的音程在 `iv` 中的下标 | `buildChord()`（`theory.js:77-112`） |

### 1.2 为什么这样设计

1. **输入域极小且封闭**。输入是「用户此刻按下的键」，`|pcs| ≤ 12`，模板库只有 29 条。穷举 348 次集合判定是微秒级开销，不需要索引结构、不需要动态规划，也不需要任何机器学习模型。零依赖纯函数还带来了可测试性：`scripts/check-theory.mjs` 用 55 条断言覆盖全部主路径。
2. **可解释性优先于覆盖率**。输出的每个字段（和弦音、音级构成、转位、省略音、额外音）都能反查到具体模板与具体音级，UI 才能直接展示「为什么是 Cmaj7」。用隐马尔可夫/神经网络的方案无法提供这种逐音解释。
3. **无时间维度是刻意的**。交互场景里「同时按下」是物理事实，不需要做 onset 聚类、不需要排除经过音——这些都是乐谱场景才出现的问题。把时间轴拿掉后，整个算法退化成一次集合匹配，代码量不到 120 行。

### 1.3 不适合什么场景（明确边界）

- **有时间轴的音乐**：无法处理琶音、先后发声、持续音叠置、跨小节延留。算法默认「所有输入音同时发声且地位相等」。
- **需要排列/voicing 判断**：八度信息在 `pcs` 处即被丢弃（仅有最低音 `bass` 幸存），无法区分密集排列与开放排列。
- **需要置信度/概率输出**：只给「主候选 + 至多 5 个备选」，没有归一化的可信度。
- **需要调性先验**：识别阶段完全不看调，副属和弦、同音异名和弦只能靠 `rank`（模板书写顺序）兜底。
- **和弦外音较多的真实乐谱**：模糊匹配仅做「缺音/多音」提示，不会主动把经过音、延留音剔除后再判定结构。

---

## 二、数据流总览

```mermaid
flowchart TD
  IN["输入 midis: number 数组"] --> N1["去重 + 升序: new Set + sort —— analyze()"]
  N1 --> N2{"长度是否为 0"}
  N2 -->|"是"| R0["返回 type = empty"]
  N2 -->|"否"| N3["bass = notes 最小值; bassPc = pc(bass)"]
  N3 --> N4["pcs = 各音 mod 12 去重后升序"]
  N4 --> N5{"pcs.length"}
  N5 -->|"等于 1"| R1["返回 type = single"]
  N5 -->|"等于 2"| R2["计算半音数 semi, 返回 type = dyad"]
  N5 -->|"大于等于 3"| N6["进入穷举匹配"]
  N6 --> N7["for root in 0..11: rel = relSet(pcs, root) —— relSet()"]
  N7 --> N8["for t in TEMPLATES: hit = iv 中被 rel 命中的个数"]
  N8 --> N9{"hit 等于 iv.length 且 rel.size 等于 iv.length"}
  N9 -->|"是"| E1["推入 exact 池"]
  N9 -->|"否"| N10{"iv.length 大于等于 3 且 hit 大于等于 3 且 hit 除以 iv.length 大于等于 0.7"}
  N10 -->|"是"| F1["推入 fuzzy 池, 记录 missing / extra"]
  N10 -->|"否"| N12{"exact 与 fuzzy 都为空"}
  E1 --> N12
  F1 --> N12
  N12 -->|"是"| R3["返回 type = unknown"]
  N12 -->|"否"| N13["选池: exact 非空则用 exact, 否则用 fuzzy"]
  N13 --> N14["排序: 精确池用 score()、模糊池用 hit*10 - missing*4 - extra*4 - rank*0.1"]
  N14 --> N15["pool 首项 = primary —— buildChord()"]
  N15 --> N16["其余项逐个建立并按 name 去重, 上限 5 个 = alternatives"]
  N16 --> N17["buildChord 内: bassRel 取模, idx = iv.indexOf(bassRel)"]
  N17 --> N18{"idx"}
  N18 -->|"等于 0"| R4["name = baseName, inversionLabel = 原位"]
  N18 -->|"大于 0"| R5["name = baseName / 低音名, inversionLabel = 第 N 转位"]
  N18 -->|"等于 -1"| R6["name = baseName / 低音名, inversionLabel = 非和弦低音（仅模糊结果可达）"]
  R4 --> OUT["返回 type = chord"]
  R5 --> OUT
  R6 --> OUT
```

一次完整调用的时序（以 C/E 为例）：

```mermaid
sequenceDiagram
  autonumber
  participant UI as App.jsx
  participant A as analyze
  participant S as relSet
  participant B as buildChord
  participant P as ChordPanel.jsx
  UI->>A: analyze([52,64,67,60], { useFlat:false })
  A->>A: new Set 去重 => [52,60,64,67]
  A->>A: bass=52, bassPc=4, pcs=[0,4,7]
  Note over A: pcs.length = 3, 不走 single / dyad 短路
  loop root = 0..11
    A->>S: relSet(pcs, root)
    S-->>A: Set 相对音程
    A->>A: 遍历 29 个 TEMPLATES 判定 exact / fuzzy
  end
  Note over A: root=0 时 rel 为 {0,4,7}，与空后缀模板完全相等 => exact
  A->>A: exact.sort，按 score 降序
  A->>B: buildChord root=0, t, useFlat, bassPc=4
  B->>B: bassRel 为 (4-0+12) mod 12 = 4, idx = 1
  B-->>A: name 为 C/E, baseName 为 C, inversion 为 1
  A-->>UI: type 为 chord, alternatives 为空, fuzzy 为 false
  UI->>P: 渲染 ChordPanel result
  P->>P: 按 result.type 分支（empty / single / dyad / unknown / chord）
  P-->>UI: 显示 C/E，标注 slash chord
```

---

## 三、关键数据结构

### 3.1 `TEMPLATES`（`theory.js:35-72`）

字段契约：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `iv` | `number[]` | 相对根音的半音数集合，集合语义（顺序仅在 `chordTonePcs` / `degrees` / 转位下标上有影响） |
| `suffix` | `string` | 和弦后缀，直接拼在根音名后；空串表示大三和弦 |
| `cn` | `string` | 中文名，UI 直接展示 |
| `family` | `string` | 家族标签（大调/小调/属/减/半减/增/挂留/五度），UI 徽章 |
| `rank` | `number` | **`.map((t,i) => ({...t, rank:i}))` 生成的全表下标 0..28**，越小越常用；参与打分（`- rank`）与模糊排序（`- rank*0.1`） |

> ⚠️ 源码注释写「`iv` 必须升序」，但实际有 **10 条模板的 `iv` 非升序**：`maj9`(0,4,7,11,2)、`9`(0,4,7,10,2)、`m9`、`6/9`、`11`、`m11`、`13`、`m13`、`add9`(0,4,7,2)、`m(add9)`。这不影响匹配（匹配是集合运算），但会影响 `chordTonePcs`、`chordToneNames`、`degrees` 的**显示顺序**与**转位下标**语义（下标是 `iv` 数组位置，不是音高顺序）。

完整模板表（29 条，按 `rank` 升序，即代码书写顺序）：

| rank | 音数 | `iv` | `suffix` | 中文名 `cn` | `family` | 以 C 为根音的和弦音 |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 5 | 0,4,7,11,2 | `maj9` | 大九和弦 | 大调 | C E G B D |
| 1 | 5 | 0,4,7,10,2 | `9` | 属九和弦 | 属 | C E G B♭ D |
| 2 | 5 | 0,3,7,10,2 | `m9` | 小九和弦 | 小调 | C E♭ G B♭ D |
| 3 | 5 | 0,4,7,9,2 | `6/9` | 六九和弦 | 大调 | C E G A D |
| 4 | 5 | 0,4,7,10,5 | `11` | 属十一和弦 | 属 | C E G B♭ F |
| 5 | 5 | 0,3,7,10,5 | `m11` | 小十一和弦 | 小调 | C E♭ G B♭ F |
| 6 | 5 | 0,4,7,10,9 | `13` | 属十三和弦 | 属 | C E G B♭ A |
| 7 | 5 | 0,3,7,10,9 | `m13` | 小十三和弦 | 小调 | C E♭ G B♭ A |
| 8 | 4 | 0,4,7,11 | `maj7` | 大七和弦 | 大调 | C E G B |
| 9 | 4 | 0,4,7,10 | `7` | 属七和弦 | 属 | C E G B♭ |
| 10 | 4 | 0,3,7,10 | `m7` | 小七和弦 | 小调 | C E♭ G B♭ |
| 11 | 4 | 0,3,7,11 | `mMaj7` | 小大七和弦 | 小调 | C E♭ G B |
| 12 | 4 | 0,3,6,10 | `m7♭5` | 半减七和弦 | 半减 | C E♭ G♭ B♭ |
| 13 | 4 | 0,3,6,9 | `dim7` | 减七和弦 | 减 | C E♭ G♭ B𝄫 |
| 14 | 4 | 0,4,6,10 | `7♭5` | 属七降五和弦 | 属 | C E G♭ B♭ |
| 15 | 4 | 0,4,8,10 | `7♯5` | 属七升五和弦 | 属 | C E G♯ B♭ |
| 16 | 4 | 0,4,8,11 | `maj7♯5` | 增大大七和弦 | 增 | C E G♯ B |
| 17 | 4 | 0,5,7,10 | `7sus4` | 属七挂四和弦 | 挂留 | C F G B♭ |
| 18 | 4 | 0,4,7,9 | `6` | 大六和弦 | 大调 | C E G A |
| 19 | 4 | 0,3,7,9 | `m6` | 小六和弦 | 小调 | C E♭ G A |
| 20 | 4 | 0,4,7,2 | `add9` | 加九和弦 | 大调 | C E G D |
| 21 | 4 | 0,3,7,2 | `m(add9)` | 小加九和弦 | 小调 | C E♭ G D |
| 22 | 3 | 0,4,7 | ``（空） | 大三和弦 | 大调 | C E G |
| 23 | 3 | 0,3,7 | `m` | 小三和弦 | 小调 | C E♭ G |
| 24 | 3 | 0,3,6 | `dim` | 减三和弦 | 减 | C E♭ G♭ |
| 25 | 3 | 0,4,8 | `aug` | 增三和弦 | 增 | C E G♯ |
| 26 | 3 | 0,5,7 | `sus4` | 挂四和弦 | 挂留 | C F G |
| 27 | 3 | 0,2,7 | `sus2` | 挂二和弦 | 挂留 | C D G |
| 28 | 2 | 0,7 | `5` | 五和弦（强力和弦） | 五度 | C G |

音数分布：**5 音 8 条 + 4 音 14 条 + 3 音 6 条 + 2 音 1 条 = 29 条**。

> 音名说明：上表「以 C 为根音的和弦音」这一列是**理论音名、混合拼写**（多数行用降号，`maj7♯5`/`aug` 用升号，`7♯5`/`dim7` 两种混用，`dim7` 的七音写作 `B𝄫`），**不是 `pcName()` 的输出**——它只用于说明模板的音程含义，不要当作接口返回值读。代码默认走升号表（`SHARP`），因此 UI 里 ♭3/♭7 会显示成 `D#/A#`（例如 `[60,64,70]` 输出 `chordToneNames: ["C","E","G","A#"]`）；只有打开「用降号♭」开关（`useFlat=true`）才显示 `B♭`。
>
> 2 音模板 `5`（`[0,7]`）在 `analyze()` 中**永远不会被用到**：双音在 `pcs.length === 2` 时已于短路分支返回 `dyad`；而三音及以上的模糊分支要求 `t.iv.length >= 3`。它存在的唯一用途是被 `diatonic.js` 的 `findTemplate()` 反查（实际上三度叠置也生成不出 `[0,7]`）——属于静态查表用的“死数据”。

### 3.2 `analyze(midis, { useFlat })` 返回契约

顶层通用字段（各 `type` 下不一定全部出现）：

| 字段 | 类型 | 出现于 | 说明 |
| --- | --- | --- | --- |
| `type` | `'empty' \| 'single' \| 'dyad' \| 'unknown' \| 'chord'` | 全部 | 分支判别 |
| `notes` | `number[]` | 全部 | **去重 + 升序后**的 MIDI（重复输入会被折叠） |
| `bass` | `number` | 除 `empty` | `notes[0]`，即最低 MIDI |
| `noteLabels` | `string[]` | 除 `empty` | 形如 `"C4"`，随 `useFlat` 变 |
| `pcs` | `number[]` | `unknown` / `chord` | 音级集合，升序 |
| `pcsNames` | `string[]` | `unknown` / `chord` | 音级名 |

四个非和弦分支的专属字段：

| `type` | 专属字段 | 语义 |
| --- | --- | --- |
| `empty` | 无 | `midis` 为空（含全重复但为空数组的情形） |
| `single` | `name`（如 `"C"`）、`label`（如 `"C4"`） | `pcs.length === 1`，含八度重叠（`[60,72]` 也是 single） |
| `dyad` | `name`（如 `"C + G"`）、`interval`（半音数 0..6）、`intervalLabel`、`inversedLabel` | `pcs.length === 2` |
| `unknown` | 无（只有 `pcs` / `pcsNames`） | 既无精确匹配也无模糊匹配 |

`chord` 分支：`primary`（对象） + `alternatives`（数组，上限 5） + `fuzzy`（布尔，标识本结果来自模糊池）。

`primary` / `alternatives[i]` 的字段（全部由 `buildChord()` 产出，`theory.js:77-112`）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `key` | `string` | `` `${root}-${t.suffix}-${idx}` ``，React 列表 key 用；**不唯一地代表和弦**（同和弦不同转位 key 不同） |
| `rootPc` | `number` | 根音音级 0..11 |
| `name` | `string` | 完整显示名，含转位：`Cmaj7` / `C/E` / `G7/C` |
| `baseName` | `string` | 不含低音的基名：`C` / `G7` |
| `suffix` | `string` | 模板后缀（空串 = 大三和弦） |
| `cn` | `string` | 中文名，来自模板 |
| `family` | `string` | 家族标签，来自模板 |
| `chordTonePcs` | `number[]` | 和弦音音级，顺序跟随 `iv` |
| `chordToneNames` | `string[]` | 上者的音名 |
| `degrees` | `string[]` | 音级构成，`DEGREE[iv[i]]`，如 `["1","3","5","7"]` |
| `intervals` | `number[]` | 即模板 `iv` 原样（**可能是非升序**） |
| `inversion` | `number` | `iv.indexOf(bassRel)`：`0` 原位、`>0` 第 N 转位、`-1` 低音不是和弦音（`-1` 只在模糊结果中出现，见 4.7） |
| `inversionLabel` | `string` | `原位` / `第一转位` / `第二转位` / `第三转位` / `第四转位` / `非和弦低音`（`INV_LABEL`，`theory.js:92,107`） |
| `missingPcs` | `number[]` | **模糊匹配**下缺失的音级（已转成绝对音级）；精确匹配恒为 `[]` |
| `extraPcs` | `number[]` | 模糊匹配下多出的音级（绝对音级） |
| `fuzzy` | `boolean` | 该候选是否来自模糊池（同一次结果内所有候选一致） |

**真实调用示例**（在仓库根目录执行 `node --input-type=module` 导入 `src/lib/theory.js` 得到的实际输出，未做任何改写）：

```js
analyze([52, 64, 67, 60]) // E3 C4 E4 G4
```

```json
{
  "type": "chord",
  "notes": [52, 60, 64, 67],
  "bass": 52,
  "noteLabels": ["E3", "C4", "E4", "G4"],
  "pcs": [0, 4, 7],
  "pcsNames": ["C", "E", "G"],
  "primary": {
    "key": "0--1",
    "rootPc": 0,
    "name": "C/E",
    "baseName": "C",
    "suffix": "",
    "cn": "大三和弦",
    "family": "大调",
    "chordTonePcs": [0, 4, 7],
    "chordToneNames": ["C", "E", "G"],
    "degrees": ["1", "3", "5"],
    "intervals": [0, 4, 7],
    "inversion": 1,
    "inversionLabel": "第一转位",
    "missingPcs": [],
    "extraPcs": [],
    "fuzzy": false
  },
  "alternatives": [],
  "fuzzy": false
}
```

> `key` 为 `"0--1"` 是因为 `` `${0}-${''}-${1}` ``：根音 0、后缀空串、转位下标 1。`key` 由 `root + suffix + idx` 三段组成，同一和弦的不同转位 key 不同；做缓存键时注意 `alternatives` 去重用的是 `name` 而非 `key`，两者口径不同。

### 3.3 辅助函数清单

| 符号 | 位置 | 签名 / 值 | 行为 |
| --- | --- | --- | --- |
| `SHARP` / `FLAT` | `theory.js:12-13` | `string[12]` | 升/降号音名表，索引即音级 |
| `pc` | `theory.js:15` | `(m) => ((m % 12) + 12) % 12` | 负数也安全 |
| `pcName` | `theory.js:16` | `(p, useFlat=false)` | 音级 → 音名 |
| `midiToName` | `theory.js:17` | `(m, useFlat=false)` | `pcName(pc(m))` |
| `midiToOctave` | `theory.js:18` | `(m) => Math.floor(m/12) - 1` | 60 → 4（中央 C = C4） |
| `midiToLabel` | `theory.js:19` | `(m, useFlat=false)` | `"C4"` |
| `midiToFreq` | `theory.js:20` | `(m) => 440 * 2^((m-69)/12)` | A4=440，仅发声用 |
| `DEGREE` | `theory.js:23` | `string[12]` | 半音数 → 级数记号，`['1','♭2','2','♭3','3','4','♭5/♯4','5','♯5/♭6','6','♭7','7']`，**模块私有，未导出** |
| `INTERVAL_CN` | `theory.js:26-29` | `string[12]` | 半音数 → 音程名（双音用），`0=同音 … 6=三全音 … 11=大七度`，**已导出** |
| `relSet` | `theory.js:75` | `(pcs, root) => Set` | 相对根音的音程集合，**模块私有** |
| `buildChord` | `theory.js:77` | `({root, t, useFlat, bassPc, missing, extra, fuzzy}) => object` | 候选对象构造器，**模块私有** |
| `analyze` | `theory.js:119` | `(midis, {useFlat=false}) => Result` | 唯一对外识别入口 |
| 导出汇总 | `theory.js:241` | `export { TEMPLATES, INTERVAL_CN }` | 仅这两个额外符号 |

---

## 四、算法逐步拆解

### 4.1 输入归一化

```js
// theory.js:120
const notes = [...new Set(midis)].sort((a, b) => a - b);
if (!notes.length) return { type: 'empty', notes };
```

- `new Set` 去的是**具体 MIDI 音高**，不是音级：`[60,60,64,67]` → `[60,64,67]`；而 `[60,72]` 保留两个元素（8.5 节会看到它最后变成 `single`）。
- 升序排序的唯一目的是让 `notes[0]` 成为**最低音**。这是整个转位推断的基础，也是最脆弱的假设（见第六章第 3 条）。

### 4.2 低音与音级集合

```js
// theory.js:123-126
const bass = notes[0];
const bassPc = pc(bass);
const pcs = [...new Set(notes.map(pc))].sort((a, b) => a - b);
const noteLabels = notes.map((m) => midiToLabel(m, useFlat));
```

`pcs` 是**升序去重后的音级集合**（集合语义，顺序只用于 `pcsNames` 展示与 `dyad` 分支的半音数计算）。八度信息在此彻底丢失，只有 `bass` 保留了单个八度事实。

### 4.3 短路分支

**单音**（`theory.js:129-138`）：`pcs.length === 1`。注意判据是**音级数**，所以 `[60,72,84]`（三个八度的 C）也走 single，`name` 取 `bass` 的音名。

**双音**（`theory.js:141-157`）：

```js
const semi = (pcs[1] - pcs[0] + 12) % 12;
const asLow = INTERVAL_CN[semi];
const asHigh = INTERVAL_CN[(12 - semi) % 12];
intervalLabel: semi <= 6 ? asLow : asHigh,
inversedLabel: semi <= 6 ? asHigh : asLow,
```

- `semi` 恒在 1..11（两音不同音级）。
- `intervalLabel` 选择「≤ 6 半音的那一侧」作为主标签，`inversedLabel` 是它的转回（转位音程）。
- 因此 **`[60,67]`（纯五度）输出 `intervalLabel: "纯四度"`、`inversedLabel: "纯五度"`**，UI 显示为「7 个半音 · 纯四度（转回：纯五度）」。这是刻意的「窄音程优先」口径，不是计算错误，但迁移到乐谱场景时必须注意：谱面写的是五度，接口给的是四度。
- `name` 用**音级名**拼（`C + G`），不含八度；`[60,72,76]` 的 `name` 是 `"C + E"` 而不是 `"C4 + E5"`。

### 4.4 根音假设与相对音程集合

```js
// theory.js:75
const relSet = (pcs, root) => new Set(pcs.map((p) => (p - root + 12) % 12));
```

把音级集合整体平移，使「假设的根音」落在 0。注意 `+12` 在 `p` 已 mod 12 后足够（`p - root ∈ [-11, 11]`）。`rel` 的**基数恒等于 `pcs.length`**（平移在 mod 12 下是双射），这一点是 4.5 节判等条件的关键。

### 4.5 精确匹配判定

```js
// theory.js:165-168
const hit = t.iv.filter((i) => rel.has(i)).length;
const isExact = hit === t.iv.length && rel.size === t.iv.length;
```

两个条件缺一不可：

- `hit === t.iv.length`：模板的每个音都**在**输入里（模板 ⊆ 输入）；
- `rel.size === t.iv.length`：输入里**没有**模板之外的音（输入 ⊆ 模板）。因为 `rel.size === pcs.length`，该条件等价于 `|pcs| === |iv|`。

合起来就是**集合相等**。少判第二个条件会让「C 大三和弦 + 一个 F」匹配成 `C`（超集误判）。

**一个由此推出的重要性质**：精确池里所有候选都满足 `|iv| === |pcs|`，所以 `score()` 的第一项 `size * 1000` 在精确池内**恒为常数**，对精确池排序完全无效（详见 4.7）。

### 4.6 模糊匹配

```js
// theory.js:169-177
} else if (t.iv.length >= 3 && hit >= 3 && hit / t.iv.length >= 0.7) {
  fuzzy.push({
    root, t,
    missing: t.iv.filter((i) => !rel.has(i)),          // 模板有、输入无
    extra: [...rel].filter((i) => !t.iv.includes(i)),  // 输入有、模板无
    hit,
  });
}
```

进入条件三个都要满足：**模板音数 ≥ 3**、**命中 ≥ 3**、**命中率 ≥ 0.7**。由此推得各音数下的实际门槛：

| 模板音数 | `hit` 下限 | 说明 |
| --- | --- | --- |
| 3 | 3 | 命中率 3/3 = 1.0，此时只可能“多音”，不会“缺音”（缺一个就 `hit=2` 被拒） |
| 4 | 3 | 3/4 = 0.75 ≥ 0.7，允许缺 1 个 |
| 5 | 4 | 3/5 = 0.6 < 0.7，所以 `hit=3` 被拒，实际下限是 4（允许缺 1 个） |
| 2 | — | 被 `iv.length >= 3` 排除 |

口径说明：

- `missing` 是**模板相对输入**的差集，元素是**相对根音的音程**，在 `buildChord` 里再转成绝对音级（`(root + i) % 12`）。
- `extra` 是**输入相对模板**的差集，元素直接是 `rel` 里的相对音程，同样转绝对音级。
- 二者都只做「提示」，不参与结构判定——**不会**因为 `extra` 里有音就把该音剔除后重判。

### 4.7 打分与排序

```js
// theory.js:181-186
const score = (c) => {
  const size = c.t.iv.length;
  const rootIsBass = c.root === bassPc ? 1 : 0;
  const bassInChord = c.t.iv.includes((bassPc - c.root + 12) % 12) ? 1 : 0;
  return size * 1000 + rootIsBass * 50 + bassInChord * 10 - c.t.rank;
};
exact.sort((a, b) => score(b) - score(a));
```

各项意图与实际效力：

| 项 | 权重 | 设计意图 | 实际效力（核对代码后） |
| --- | --- | --- | --- |
| `size * 1000` | 主导 | 「音多的和弦优先」：九和弦 > 七和弦 > 三和弦 | 在**精确池内恒为常数**（精确匹配要求 `|iv| = |pcs|`），对精确排序**完全无效**；模糊池用另一套公式，同样没有 size 项 |
| `rootIsBass * 50` | 强 | 「原位优先于转位」 | 精确池内**唯一起作用的加分项**：`bassInChord` 恒定后与 `size` 一样在比较中抵消，于是只比 `50 - rank`；50 > 同音数组内 rank 极差（最大 13），原位恒胜转位 |
| `bassInChord * 10` | 弱 | 「低音至少是和弦音」 | **在精确池内恒为 10，同样失效**：精确匹配保证 `bassRel ∈ iv`（`bassPc ∈ pcs`，集合相等时低音必然落在模板内），所以 `idx ≥ 0` 恒成立。它不会被 `rank` 反超——它根本不参与比较 |
| `- rank` | 微调 | 按书写顺序（常用度）打破平局 | 精确池内**实际生效的两个判据之一**（另一个是 `rootIsBass`），负责同档内排序 |

> **为什么 `bassInChord` 必然恒为 1（可自证）**：精确匹配要求 `relSet(pcs, root)` 与 `t.iv` 集合相等；而 `bassPc` 一定属于 `pcs`，所以 `(bassPc - root + 12) % 12` 一定属于 `rel`，也就一定属于 `t.iv`。因此精确池内不存在「低音不在和弦内」的候选。
>
> **全空间扫描佐证**（3–12 音级的全部 4017 个非空组合，低音取最小音级）：有精确匹配的池共 **265** 个（3 音级 52、4 音级 129、5 音级 84），其中 **61** 个含 ≥2 个候选（54 个 2 候选、4 个 3 候选、3 个 4 候选）。全部 265 个池中 `bassInChord` 取值集合为 `{1}`，`idx` 取值集合为 `{0,1,2,3,4}`，**`idx === -1` 出现 0 次**。

**rank 的极差必须按音数分组看**：同池候选音数必相同（精确匹配要求 `|iv| = |pcs|`），所以能互相比较的只有同组 rank：

| 音数 | rank 区间 | 组内极差 |
| --- | --- | --- |
| 5 | 0–7 | 7 |
| 4 | 8–21 | **13** |
| 3 | 22–27 | 5 |
| 2 | 28 | 0 |

全表 0–28 只是「整库维度」，**跨音数比较不可能发生**（例如 rank 0 与 rank 20 分属 5 音组与 4 音组，绝不会同池）。因此 `rank` 只在与 `rootIsBass` 无关的平局里起作用；而 `50` 远大于任何一组极差（最大 13），原位恒胜转位。

精确池的排序结果因此可归纳为：**原位 > 转位**，同档再看 `rank`（越靠前越优先），全平时依赖 `Array.prototype.sort` 的稳定性——候选是按 `root` 0→11、模板顺序推入的，所以并列时**根音音级小的胜出**。这也解释了对称和弦的固定答案：`[60,64,68]` → `Caug`（另外两个 `Eaug/C`、`G#aug/C` 进 alternatives，三者同 rank、同 `bassInChord`，只差 `rootIsBass`），`[60,63,66,69]` → `Cdim7`（其余三个进 alternatives）。

> 「非和弦低音」（`inversion: -1`）在精确池中**不可达**（需要 `bassRel ∉ iv`，与集合相等矛盾，扫描 0 命中），只可能出现在**模糊结果**里，见 4.9。

模糊池用另一套排序（`theory.js:189-194`）：

```js
const sa = a.hit * 10 - a.missing.length * 4 - a.extra.length * 4 - a.t.rank * 0.1;
const sb = b.hit * 10 - b.missing.length * 4 - b.extra.length * 4 - b.t.rank * 0.1;
if (Math.abs(sa - sb) > 1e-6) return sb - sa;              // 分差 > 1e-6 按分数
return (b.root === bassPc ? 1 : 0) - (a.root === bassPc ? 1 : 0);  // 并列则根音在低音者优先
```

- 命中 +10、缺音 −4、多音 −4：缺一个音（−4）比多一个音（−4）等罚，命中一音的收益（+10）大于一次误差（−4），所以「命中更多」优先于「误差更少」。
- `rank * 0.1` 是最小量级的平局打破器；`1e-6` 阈值保证浮点比较不会被表示误差干扰，从而让并列真的落到「根音在低音」这一条上。
- **没有 `size * 1000`**：模糊池的音数不固定（3~5 音模板都在池里），若沿用精确池公式会让 5 音模板无条件胜出。这是两套公式必须分开的原因。

### 4.8 候选合并与去重

```js
// theory.js:196-226
if (!exact.length && !fuzzy.length) return { type: 'unknown', ... };
const pool = exact.length ? exact : fuzzy;   // 精确存在则模糊整体丢弃
const isFuzzy = !exact.length;
const primary = buildChord({ ...pool[0], useFlat, bassPc, missing: ..., extra: ..., fuzzy: isFuzzy });

const seen = new Set([primary.name]);
const alternatives = [];
for (const c of pool.slice(1)) {
  const chord = buildChord({ ...c, useFlat, bassPc, ... });
  if (seen.has(chord.name)) continue;
  seen.add(chord.name);
  alternatives.push(chord);
  if (alternatives.length >= 5) break;
}
```

三个要点：

1. **精确优先，整体分流**。只要有一个精确匹配，模糊池里的候选**全部丢弃**，不合并、不追加。所以「6 个音里恰好凑出一个 5 音模板」时，不会同时给出「缺音版」的解释。
2. **主候选 + 至多 5 个备选**（`alternatives.length >= 5` 即 break），最终最多 6 条解释。
3. **按 `name` 去重**，不是按 `key`。`name` 含转位后缀，因此 `C/E` 与 `C/G` 视为不同候选；但两个不同根音若拼出同名（如同音异名）会被折叠，保留先出现（排序更前）的那一个。

### 4.9 转位与 slash 记法

```js
// theory.js:78-92
const chordTonePcs = t.iv.map((i) => (root + i) % 12);
const bassRel = (bassPc - root + 12) % 12;
const idx = t.iv.indexOf(bassRel);
const inverted = idx > 0;
const nonChordBass = idx === -1;

const baseName = `${pcName(root, useFlat)}${t.suffix}`;
const name = idx > 0
  ? `${baseName}/${pcName(chordTonePcs[idx], useFlat)}`
  : nonChordBass
    ? `${baseName}/${pcName(bassPc, useFlat)}`
    : baseName;
```

- `bassRel` 是「低音相对根音的音程」，取模保证 `[-11,11] → [0,11]`。
- `idx === 0`：低音就是根音 → 原曲，`name` 不带斜线。
- `idx > 0`：低音是第 `idx` 个和弦音 → `name` 斜线后取 `chordTonePcs[idx]` 的音名，`inversionLabel` 取 `INV_LABEL[idx]`（`['原位','第一转位','第二转位','第三转位','第四转位']`）。
- `idx === -1`：低音不在和弦里 → `name` 斜线后取**实际低音**音名，`inversionLabel` 为 `非和弦低音`。**这只可能发生在模糊结果里**（精确匹配时 `bassRel ∈ iv` 恒成立，见 4.7）。实测：`analyze([49, 60, 62, 63])` → `primary.name = "Cm(add9)/C#"`、`inversion: -1`、`inversionLabel: "非和弦低音"`、`extraPcs: [1]`、`fuzzy: true`。更常见的形态是出现在**备选**上：`analyze([60,64,67,70,73])` 的主候选是 `C7`（`inversion: 0`、原位），而它的 4 个备选 `C#dim7/C`、`Edim7/C`、`Gdim7/C`、`A#dim7/C` 全是 `inversion: -1`（这几个和弦都不含低音 C）。
- 关于「第 N 转位」的编号：它是 **`iv` 数组下标**，符合三和弦/七和弦的常规记法；但对 `iv` 非升序的模板（如 `9` = `0,4,7,10,2`），下标 4 表示低音是九音，`inversionLabel` 会是「第四转位」——这在古典理论里不存在，只在本引擎内部自洽。
- `inverted` 变量（`theory.js:81`）计算后**未被使用**，是死代码；逻辑实际走 `idx > 0` 与 `nonChordBass`。
- 八度信息不参与：`[52,64,67,60]`（E3 最低）与 `[52,60,64,67]`（E3 最低，顺序不同）输出一致，因为 `notes` 已升序；而 `[52,64,67,72]`（E3 最低但 C 在更高八度）同样给出 `C/E`——引擎只关心「最低音是哪个音级」。

### 4.10 复杂度

- **时间**：主循环 `12` 个根音 × `29` 个模板 = **348 次模板判定**；每次判定做 `filter`（≤ 5 次 `Set.has`）与 `relSet` 构造（≤ 12 次）——上界约 `348 × (12 + 5)` ≈ 6k 次基本操作量级，实测亚毫秒。排序 `O(k log k)`，`k ≤ 348`。整体对输入长度**几乎不敏感**（`|pcs| ≤ 12` 是硬上界），可视为 `O(12 × 模板数)` 的**常数级**算法。
- **空间**：`exact` / `fuzzy` 池最多各 348 项；每项只存 `{root, t}` 引用（模糊项多 3 个小数组），因此空间同样 `O(12 × 模板数)`。返回对象只保留 6 个候选。
- 实践含义：**不需要缓存、不需要 Web Worker**。迁移到乐谱场景时，瓶颈不在识别函数本身，而在事件切片与 I/O（见 7.7）。

---

## 五、边界与异常

| 输入场景 | 实际行为 | 依据 |
| --- | --- | --- |
| 空数组 `[]` | `{ type:'empty', notes:[] }` | `theory.js:121` |
| 单音 `[60]` | `{ type:'single', name:'C', label:'C4' }` | `theory.js:129` |
| 同一音级多个八度 `[60,72,84]` | `type:'single'`（判据是 `pcs.length`），`notes` 保留三音，`bass=60` | `theory.js:129` |
| 两个音级 `[60,67]` | `type:'dyad'`，`interval:7`、`intervalLabel:'纯四度'`、`inversedLabel:'纯五度'` | `theory.js:141-157` |
| 两个音级含八度重叠 `[60,72,76]` | `type:'dyad'`，`name:'C + E'`（音名不带八度） | 同上 |
| 完全重复输入 `[60,60,64,67]` | 去重后按 3 音处理 → `C` | `theory.js:120` |
| 三音但无任何模板命中 `[60,61,62]` | `{ type:'unknown', pcs:[0,1,2], pcsNames:['C','C#','D'] }` | `theory.js:196-198` |
| 音级数超过模板最大音数 `[60,62,64,65,67,69,71]`（7 音级） | 无精确匹配（无 6/7 音模板，精确池只覆盖 3/4/5 音级）→ 全部进模糊池，按 `hit*10 - 4*(缺+多) - rank*0.1` 取最优。实测主候选 `Cmaj9`（`extraPcs:[5,9]`，仅 2 项——7 个音里有 5 个恰好构成大九和弦），备选 `Fmaj9/C`、`G9/C`、`Dm9/C`、`Am9/C`、`C6/9` | 4.6 / 4.7 |
| 音级数 6，但含某 5 音模板全部音 + 1 个额外音（`[60,64,67,71,74,77]`） | 结果 `fuzzy:true`，主候选 `Cmaj9`（`hit=5, extra=[5]`），备选含 `G11/C`、`G13/C`、`Cmaj7`、`G7/C`、`Em7/C` | 实测 |
| 和弦外音高于低音 `[60,64,67,70,73]`（C7 + C♯5，**低音仍是 C**） | 主候选 `C7`、`inversion: 0`、`inversionLabel:'原位'`、`name:'C7'`（**无斜线**）、`extraPcs:[1]`、`fuzzy:true`；`inversion:-1` 只出现在 4 个备选（`C#dim7/C` 等）上 | `theory.js:82,88-89` + 实测 |
| 低音本身是外音 `[49,60,62,63]`（C♯3 + C D D♯） | `primary:'Cm(add9)/C#'`、`inversion:-1`、`inversionLabel:'非和弦低音'`、`missingPcs:[7]`、`extraPcs:[1]`、`fuzzy:true` | 实测 |
| 对称和弦 `[60,64,68]` / `[60,63,66,69]` | 主候选固定为根音音级最小者（`Caug` / `Cdim7`），其余对称解进 alternatives | 4.7 稳定性分析 |
| `useFlat:true` | 只影响音名拼写（`Db/F/Ab`），**不影响任何判定与排序**（内部全用数字音级） | `theory.js:16` |
| 超大/负数 MIDI（如 `-1`、`200`） | `pc()` 安全（负数同理）；`midiToOctave` 会给出 `-2` / `15` 之类；识别逻辑不校验音域 | `theory.js:15,18` |
| 数字字符串 `['60','64','67']` | JS 的隐式转换让它**正常工作**：`sort` 的 `a - b`、`pc` 的 `% 12` 都会转成数字，返回 `type:'chord'`、`primary.name:'C'`。**不要依赖这个行为**（`new Set` 会把 `'60'` 与 `60` 当成两个元素） | 无校验代码 + 实测 |
| 含 `NaN` `[60,NaN,64,67]` | **不会**落入 `unknown`：`sort` 比较器因 `NaN` 失效、`pc(NaN)` 得 `NaN`，最终给出 `type:'chord'`、`primary.name:'C'`、`extraPcs:[NaN]`（JSON 序列化为 `null`）、`noteLabels:["C4","undefinedNaN","E4","G4"]`、`fuzzy:true` ——**静默的错误结果** | 实测 |

---

## 六、现有实现的局限（面向乐谱场景）

逐条给出「机制原因 → 对乐谱识别的具体影响」。

1. **只有音高集合，没有时间维度**
   机制：`analyze()` 的唯一入口是 `number[]`，返回前不做任何时序处理。
   影响：无法处理琶音（`C4 E4 G4` 依次奏出）、先后发声的声部进入、持续音的叠置。乐谱中「和弦」是一个**时间段**的属性，而本引擎只回答「这一瞬间按了什么」。

2. **所有音等权、且假定同时发声**
   机制：`pcs` 是 `Set`，没有任何权重字段；`score()` 只看音数与低音位置。
   影响：无法区分强拍/弱拍、无法把经过音（passing tone）、延留音（suspension）、装饰音（ornament）、辅助音降权或剔除。一个带 4 个和弦外音的小节会被模糊匹配给出 `extraPcs` 很长的“近似答案”，而不是先剔除再判定。

3. **低音 = 最低 MIDI 音**
   机制：`bass = notes[0]`。
   影响：乐谱是多声部结构，「低音」应是**最低声部的最低声部音**（或按编制指定的 bass 声部）。把大提琴持续音 C2、中提琴 G3、小提琴 E4、G4 混在一起时，`bass` 恰好是持续音——可能产生「非和弦低音」的解释。反过来，若某声部有更低的装饰性经过音（如低音声部的下行音阶），`bass` 会被瞬时带偏，导致转位判定抖动。

4. **同一音级多八度被折叠**
   机制：`pcs = [...new Set(notes.map(pc))]`。
   影响：丢失排列（voicing）信息，无法判断密集/开放排列、无法输出「Drop2」「转位后原位排列」等钢琴/吉他记号；也无法用重覆音数量作为权重（三音和弦里 C 出现 3 次、E 与 G 各 1 次，通常意味着 C 更可能是根音，这个信号被丢掉）。

5. **无调性上下文**
   机制：识别阶段完全不读 `roman.js`，调性只在展示层（`ChordPanel` → `RomanPanel`）参与。
   影响：副属和弦（C 大调里的 D7 = V/V）会被识别为 `D7` 并在级数层标成「性质不符的 II7」，而不是 V/V；等音异名和弦（`C6` vs `Am7/C`、`Cdim7` vs `D#dim7`）只能靠 `rank` 与根音音级大小兜底，与调内功能无关。同一串音在不同调里应给出不同首选，当前做不到。

6. **无法输出置信度**
   机制：只有 `primary` + `alternatives[]` + 布尔 `fuzzy`；`rank` 与内部得分**未写入返回对象**。
   影响：下游无法设定「低于阈值判 N.C.」，也无法在乐谱里做「一小节内多片段投票」。要做这件事需要先把 `rank`（或得分）暴露出来（见 8.2）。

7. **等音拼写只由全局 `useFlat` 决定**
   机制：`pcName(p, useFlat)` 只有两套表，与调号无关。
   影响：`[61,65,68]` 在默认升号下输出 `C#`（`chordToneNames: ["C#","F","G#"]`）——`F` 其实是 `E♯`，`G#` 在降号调里应是 `A♭`。乐谱场景必须按调号拼写（F 大调不应出现 `A#`），否则标签与谱面不一致。这是**纯展示层问题**，但迁移时必须一并解决。

8. **和弦外音/省略音只做提示，不参与结构判定**
   机制：`missing` / `extra` 只写进 `missingPcs` / `extraPcs`，不触发重算。
   影响：`[60,64,70]`（C E B♭）给出 `C7`（缺 G）与 `C7♭5`、`F#7♭5/C`、`C7♯5` 四个并列可能的解释，引擎无法判断「这是省略五音的属七」还是「这是 C7♭5 少了个 G♭」。

9. **不支持和弦切分/变化和弦的显式建模**
   机制：`TEMPLATES` 是**封闭枚举**，29 条，`iv` 全是固定集合。匹配是集合相等/子集，没有“可叠加的变化音”维度。
   影响：`C7(♭9)`、`C7(♯9,♭13)`、`Cadd9(no3)`、`Cmaj7♯11` 等只能靠最近模板 + `extraPcs` 勉强表达；`sus` 与 `add` 的自由组合（如 `7sus4(♭9)`）无法表示。这是“枚举式模板库”的固有上限。

---

## 七、迁移到乐谱和弦识别的适配方案

目标：在**不改动** `theory.js` 识别核心的前提下，把「乐谱事件流」适配成 `analyze()` 能吃的「音高数组 + 唯一低音」，并在外层补上时间切片、候选筛选、置信度与后处理。

### 7.1 事件模型

统一的音符事件（建议所有时间单位用**拍（beat）**的浮点，或统一用 tick 后再归一）：

```ts
type NoteEvent = {
  midi: number;        // 音高（已含连音线合并后的实际音高）
  onset: number;       // 起始时间（拍）
  duration: number;    // 时值（拍），> 0
  voice: number;       // 声部号（MusicXML <voice>，MIDI channel/track 的映射）
  measure: number;     // 小节序号（0 起）
  beat: number;        // 小节内拍位（浮点，便于 3/4、6/8 的拍内位置）
  tie: 'start'|'continue'|'stop'|null;  // 连音线状态（合并后可置 null）
  staff?: number;      // 谱表（钢琴大谱表用 1/2 区分左右手）
};
```

**MusicXML → 事件**（关键映射）：

| MusicXML | 事件字段 | 备注 |
| --- | --- | --- |
| `<note><pitch><step>/<alter>/<octave>` | `midi = (octave+1)*12 + stepPc + alter` | 必须用 `<alter>` 才能正确表达 `C♯`/`C♭`；不要用 `pcName` 反推 |
| `<note><duration>` | `duration` | 单位是 `divisions`，需除以 `<attributes><divisions>` 得到四分音符数，再乘拍号换算 |
| `<note><voice>` | `voice` | 缺省为 1；无 `<voice>` 的乐谱需按 `<staff>` + 和弦（`<chord/>`）自建声部 |
| `<note><tie type="start/stop">` | `tie` | 与 `<notations><tied>` 需交叉校验（两者都要看，历史文件常只写一个） |
| `<note><chord/>` | 与前一 `<note>` 合并为同时发声 | `<chord/>` 的音符**不推进时间**，`onset` 等于前一个音 |
| `<backup>` / `<forward>` | 时间游标回退/前进 | 多声部乐谱必须实现，否则第二声部时间全错 |
| `<rest>` | 不产生事件 | 仅推进时间游标 |
| `<attributes><time>` | 小节长度 / `beat` 计算 | 变拍号要逐小节记录 |
| `<harmony><root><kind>` | 标注（ground truth） | 只用于评测，不进入识别流程 |

**MIDI → 事件**：按 (channel, note) 配对 note-on/note-off；`onset = on.tick / ppq`，`duration = (off.tick - on.tick) / ppq`；`velocity` 可作为权重来源（见 7.3）；同 tick 多 note-on 即视为同时发声；`sustain pedal`（CC64）建议**不合并**到 duration（会污染切分），只作为可选权重来源。

### 7.2 时间切片（segmentation）

原则：**和弦只在“发声集合发生变化”的时刻才可能改变**，因此切片边界 = 所有 onset 与 offset 的并集。

```
function segment(events, { minDur = 0.125, mergeSameSet = true } = {}) {
  // 1. 收集边界
  const bounds = new Set();
  for (const e of events) {
    if (e.duration <= 0) continue;
    bounds.add(e.onset);
    bounds.add(e.onset + e.duration);
  }
  const t = [...bounds].sort((a, b) => a - b);

  // 2. 相邻边界成段
  const segs = [];
  for (let i = 0; i + 1 < t.length; i++) {
    const start = t[i], end = t[i + 1];
    if (end - start < minDur) continue;                 // 过滤极短碎片（装饰音、MIDI 抖动）
    const active = events.filter(e => e.onset < end && e.onset + e.duration > start);
    if (!active.length) continue;                        // 全休止段
    segs.push({ start, end, events: active });
  }

  // 3. 相邻同集合合并（连音线、同音重复、切分造成的假边界）
  if (!mergeSameSet) return segs;
  const out = [];
  for (const s of segs) {
    const key = setKey(s.events);        // 声音集合的规范键：voice+midi 排序后 join
    const last = out[out.length - 1];
    if (last && last.end === s.start && last.key === key) {
      last.end = s.end;                  // 只延长，不新增
    } else {
      out.push({ ...s, key });
    }
  }
  return out;
}
```

三个工程细节：

- **最小持续时间阈值** `minDur`：建议 1/8 拍（`0.125`）。低于此值的片段多为装饰音、颤音、MIDI 时序误差，直接丢弃；同时也避免了“每 1 tick 一段”的爆炸。
- **跨小节处理**：切片本身**不需要知道小节线**——小节线不改变发声集合，强行在小节线处切会增加无意义片段。小节信息用于**后处理聚合**（7.6）与**强拍加权**（7.3），不用于切分。
- **连音线（tie）合并**：**必须在切片前**合并。做法：把所有 `tie === 'start'` 与后续 `tie` 为 `continue/stop` 且 `midi` 与 `voice` 相同的音符合并成一个事件，`duration` 累加，`onset` 取首个。若不合并，长音会在每个后续音符的 offset 处制造边界，导致同一和弦被切成多段（技术上无害，但有 3 个副作用：片段数暴增、`minDur` 过滤可能误杀真和弦、后续小节投票被稀释）。

### 7.3 候选音筛选（把“哪些音算和弦音”先粗筛一遍）

在调用 `analyze()` **之前**做，目的是把和弦外音排除，减小 `extra`：

1. **强拍加权**：定义权重 `w = accent(beat) * durWeight(duration) * velWeight(velocity)`。
   - `accent(beat)`：小节首拍 1.0；3/4 的第二拍、4/4 的第三拍 0.8；其余拍 0.6；反拍（`beat % 1 === 0.5`）0.4。
   - `durWeight(d)`：`min(1, d / 1.0)`，即一拍及以上视为满权。
   - `velWeight(v)`：`v / 100` 截断到 `[0.3, 1.2]`（MIDI 输入才有）。
   - 用法：权重低于阈值的音**不参与识别**，但保留在 `extraPcs` 提示里；或作为 tie-break 参考（当前引擎不支持权重，只能做二值筛选）。
2. **短时值装饰音过滤**：`duration < 0.25` 拍且不在强拍（`accent < 0.8`）的音直接剔除。这是对倚音、回音、颤音最省事的近似处理。
3. **持续音（suspension / pedal）**：若某音在当前片段已**跨越 ≥ 2 个片段且跨小节线**，且**不属于相邻片段候选和弦**，则视为持续音——优先尝试两个方案并比对得分：(a) 保留（作为和弦音）；(b) 剔除（作为持续音）。取模糊得分更高者，并在结果里标注 `pedalTone`。
4. **同音重复去重**：同一 `midi` 在同一片段出现多次（多声部齐奏、双谱表重叠）只保留一次——`analyze()` 内部已按 MIDI 去重（`theory.js:120`），但**跨声部的同一音级不同八度不会去重**，需要在适配层按 `midi` 显式去重，避免“8 个音级”式的虚高复杂度。

### 7.4 调用适配层

```ts
// 适配层：把片段翻译成 analyze() 的参数
function recognizeAt(events, time, opts = {}) {
  const { minDur = 0.125, useFlat = false, maxNotes = 12 } = opts;

  // 1. 取该时刻发声的音
  const active = events.filter(e => e.onset <= time && time < e.onset + e.duration && e.duration > 0);
  if (!active.length) return { type: 'empty', confidence: 0, time };

  // 2. 去重（按 midi）、排序（升序保证 notes[0] 是最低音）
  const uniq = [...new Map(active.map(e => [e.midi, e])).values()]
    .sort((a, b) => a.midi - b.midi);

  // 3. 音数保护：超过 12 个音一定是脏数据；超过 7 个音级已无模板可精确匹配
  const notes = uniq.slice(0, maxNotes).map(e => e.midi);

  // 4. 调核心：bass 由 analyze 内部取 notes[0]
  const result = analyze(notes, { useFlat });

  // 5. 记录 bass 的来源（哪个声部/哪只手），供后处理与转位判定参考
  const bassEvent = uniq[0];

  return {
    ...result,
    time,
    bassVoice: bassEvent?.voice ?? null,
    bassStaff: bassEvent?.staff ?? null,
    confidence: scoreConfidence(result),   // 见 7.6
  };
}
```

**必须知道的约束**：`analyze()` 内部必然 `sort` 后取 `notes[0]` 作为低音（`theory.js:120,123`），**调用方无法指定低音**。若乐谱场景需要「低音取指定声部」而非「全局最低音」，只能二选一：

- **方案 A（不改源码）**：把非低音声部低于目标低音的音**排除**在 `notes` 之外（等于人工裁剪），或只在需要时传入低音声部 + 上方声部。
- **方案 B（最小侵入）**：给 `analyze` 增加 `bassPc` 选项。`bassPc` 在函数体内共有 **4 个读取点**，改一处变量即可全部生效：

| 读取点 | 位置 | 用途 |
| --- | --- | --- |
| `score()` 的 `rootIsBass` | `theory.js:183` | 原位判定加分 |
| `score()` 的 `bassInChord` | `theory.js:184` | （精确池恒为 1，见 4.7） |
| 模糊排序的并列 tie-break | `theory.js:193` | 分数相同时「根音在低音」优先 |
| `buildChord()` 的 `bassRel` / 斜线命名 | `theory.js:79`、`89` | 转位下标与 slash 音名 |

```js
export function analyze(midis, { useFlat = false, bassPc: forcedBass } = {}) {
  ...
  const bassActual = pc(bass);              // 真实最低音，保持原语义
  const bassPc = forcedBass ?? bassActual;  // 替换原来的 const bassPc = pc(bass);
  ...
  return { ..., bassPc, bassActual };       // 建议一并回传，供上层区分
}
```

> **警示**：强制 `bassPc` 后，返回对象的 `bass`（`theory.js:231`）与 `noteLabels`（`232`）仍然是**真实最低音**，会与 `inversion` 的语义打架——`name` 里的斜线音（由强制 `bassPc` 推出）可能不等于 `noteLabels[0]`。因此方案 B 必须同时回传 `bassActual`，上层展示时明确区分「结构低音（决定转位）」与「实际最低音」。

方案 B 是推荐做法，但会改变公共 API（需同步 `App.jsx:115` 的调用与测试）。

### 7.5 低音判定

三层规则，从强到弱：

1. **指定声部优先**：若做了声部分析（MusicXML 的 `<voice>` 或 MIDI track 映射），`bass` = 最低编号声部在该时刻的最低音。这是记谱意义上的「低音」。
2. **全局最低音**：无声部信息时退化为 `min(midi)`，即当前 `analyze()` 的行为。
3. **持续音排除后重算**：若最低音被判定为持续音（7.3 第 3 条）且不属于候选和弦，则取**次低音**作为 `bass`，并在结果里保留 `pedalBass` 字段说明实际最低音。

转位识别与「实际低音」的差异要显式建模：乐谱里常见「低音是持续音、上方和声在变」（如管风琴 pedal point），此时
`inversion` 应由**和弦结构的最低音**决定，`name` 的 slash 部分应写**实际低音**。当前 `buildChord()` 把两者绑在同一个 `bassPc` 上（`idx` 与 `name` 同源），迁移时建议在适配层区分：

```ts
{ inversionByStructure: idxFromChordTones, bassLabel: actualBassPc }
```

### 7.6 结果后处理

1. **N.C.（无和弦）判定**：满足任一即输出 `N.C.`（no chord）：
   - 片段内音级数 `< 2`（单音/休止）；
   - 音级数 `=== 2` 且 `dyad.interval` 不属于 {3,4,5,7,8,9}（不是三度/四度/五度/六度骨架，多为噪声或打击乐）；
   - `result.type === 'unknown'`；
   - 置信度 `< 阈值`（默认 `0.55`，需按 7.8 的评测集标定）。
2. **置信度**（在没有改动 `theory.js` 的前提下，只能用返回对象里已有字段）：

```ts
function scoreConfidence(r) {
  if (!r || r.type === 'empty') return 0;
  if (r.type === 'single' || r.type === 'dyad') return 0.5;   // 信息量不足，中性值
  if (r.type === 'unknown') return 0;
  const c = r.primary;
  const n = c.intervals.length;
  const cov = (n - c.missingPcs.length) / n;                       // 覆盖率：模板有多少音真的响了
  const pur = r.pcs.length ? (r.pcs.length - c.extraPcs.length) / r.pcs.length : 0; // 纯度：输入有多少音被解释
  const amb = 1 / (1 + r.alternatives.length);                     // 歧义度：备选越多越不可信
  return Math.min(0.99, 0.45 * cov + 0.35 * pur + 0.20 * amb);
}
```

标定参考（用实测输出验算）：`Cmaj7`（精确、无备选）→ `0.45+0.35+0.20 = 1.00` 截断为 `0.99`；`[60,64,70]`（模糊 `C7`，缺 G，3 个备选）→ `0.45×0.75 + 0.35×1 + 0.20×0.25 = 0.7375`。这说明该公式能区分「干净的和弦」与「省略音的属七」，但对「精确但对称（Caug 有 2 个备选）」会给出 `0.45+0.35+0.0667 = 0.867`——比想象的略高，若需要更严格，可对 `r.fuzzy === false` 且 `alternatives.length > 0` 的情形额外乘 `0.9`。

> 若要更准确的置信度，需把内部得分暴露出来（`rank` 或 `score`），见 8.2。

3. **与 `analyzeInKey()` 结合输出级数**：`roman.js` 已能给出 `degree`、`accidental`、`roman`、`mismatch`、`outOfKeyTones`、`harmonicMinor`。直接调用：

```ts
const info = analyzeInKey(result.primary, { tonic, mode, useFlat });
// info.roman → 'V7' / 'V65' / '♭III' / 'viiø7'
```

**注意**：当前 `analyzeInKey()` **不产出副属和弦记法**。C 大调里的 D7 会得到 `roman: 'II7'` + `mismatch: true`（因为 D 在音阶内，`expected: ['ii']`，性质不符），而不是 `V7/V`。若要 `V7/V`，需在适配层补一条规则：

```ts
// 副属和弦：属功能七和弦，其下五度（= 根音 + 5 模 12）为调内音且能定级
function appliedDominant(chord, keyCtx) {
  const isDom = ['7', '7♭5', '7♯5', '9', '13', '7sus4'].includes(chord.suffix);
  if (!isDom) return null;
  const target = pc(chord.rootPc + 5);                 // 解决目标
  const t = degreeOf(target, keyCtx);                  // roman.js 已导出
  if (!t?.inKey) return null;
  if (chord.rootPc === pc(keyCtx.tonic + 7)) return null;  // V 本身不是副属
  return `V7/${t.roman}`;                              // 如 D7 → V7/V
}
```

4. **小节级聚合（投票）**：一个和弦常跨越整小节，片段级结果会抖动。按小节（或按拍，可配）收集片段结果，用 `confidence * 时值` 加权投票，取票数最高者为该小节/该拍的标签；若最高票占比 `< 0.6`，标记为“存疑”而非强行给标签。这能显著压低「转位在相邻片段间跳动」造成的错误。

### 7.7 缓存与性能

- **粒度**：以「小节 × 拍」为键缓存 `recognizeAt()` 的结果；键 = `` `${measure}:${beatIndex}` ``。切分边界天然落在拍点附近，命中率高。
- **片段复用**：`segment()` 产出的片段是**不相交区间**，同一片段被多次查询时直接复用（`Map<segmentIndex, result>`）。片段不可用时（如用户在 UI 上拖动时间轴）用**二分查找**定位片段，`O(log n)`。
- **集合键缓存**：同一 `voice+midi` 集合的 `analyze()` 结果只依赖音高数组，可用 `` `${sortedNotes.join(',')}` `` 作二级缓存键（比片段键更通用，跨小节可命中，尤其适合重复的和声进行）。注意缓存键必须含 `useFlat`。
- **预处理一次性完成**：tie 合并、`<backup>/<forward>` 时间游标、声部编号都应在解析期一次算好，存为扁平数组，不要在每个片段里重复解析 XML。
- **规模估算**：一次 `analyze()` 约 348 次集合判定（4.10），一段 100 小节的四声部众赞歌约 300~600 个片段，全量识别在**几十毫秒**量级；性能瓶颈在 XML 解析与 `active` 过滤（`events.filter` 是 `O(n)`，可用区间树降到 `O(log n + k)`，但对 1e4 量级事件不必优化）。

### 7.8 验证方案

1. **数据**：需要带和弦标注的符号化乐谱。可用资源（均为公开数据集，注意各自的标注口径差异）：
   - MusicXML + `<harmony>` 标注的流行/爵士曲集；
   - 众赞歌类语料（四声部、和声规整，适合验证转位与级数），如 *When in Rome* 提供的罗马数字标注；
   - McGill Billboard 等带和弦标签的音频数据集（需先做音频→MIDI 转换，误差会污染评测，仅作补充）。
2. **对齐**：把标注的「和弦区间」与 7.2 的片段按时间求交，得到「片段 × 标注」配对；标注边界与片段边界不重合时，**以标注边界为准切片段**（否则切分误差会被误算成识别误差）。
3. **指标**（分层报告，避免只看一个数）：
   - **音级集合完全匹配率**：候选的 `chordTonePcs` 集合与标注和弦的音级集合完全相等——衡量“结构”是否正确。
   - **根音准确率**：`rootPc` 相等（忽略性质）。
   - **性质准确率**：在根音正确的前提下，`suffix` 映射到统一的性质枚举（maj/min/dim/aug/hdim/dom/sus）后相等。
   - **低音/转位准确率**：`bass` 音级 或 `inversion` 相等——直接反映 7.5 的低音判定质量。
   - **标签串完全一致率**：`name` 与标注规范化后相等（最严格，最能暴露等音拼写问题）。
   - **片段级 P/R/F1**：以（根音, 性质）二元组为单位，按时值加权的 precision / recall / F1（与 `mir_eval.chord` 的口径一致，便于横向对比）。
   - **N.C. 误判率**：被标为 N.C. 而实际有和弦的比例（7.6 阈值过激的直接指标）。
4. **消融**：分别关闭「强拍加权」「装饰音过滤」「持续音剔除」「小节投票」，量化每个后处理步骤的贡献，避免把收益归因错。

---

## 八、扩展路线

1. **扩充模板库**（改动最小、收益直接）：`maj7♯11`、`7alt`、`7♭9`、`7♯9`、`m7♭5(add11)`、`sus2/sus4` 与七音的组合。注意 `rank` 由数组下标自动生成（`theory.js:72`），**插入位置即优先级**，新增模板应插在对应音数分组的合适位置，否则会改变既有判定（尤其 `dim7`/`aug` 这类对称和弦的主候选）。同时 `roman.js` 的 `SUFFIX_CLASS` 需同步补后缀，否则会落到 `deriveQuality()` 兜底，可能给出错误的大小写与转位标记族。
2. **暴露置信度**：在 `buildChord` 返回值里加 `rank: t.rank` 或 `score`，让 7.6 的置信度公式可以直接用真实得分差，而不是用备选个数近似。
3. **支持 voicing / 排列**：把 `notes`（已升序、含八度）与 `bass` 之外的信息保留下来，增加 `voicing: { span, density, doubledPcs }` 字段。注意这需要 `analyze` 不要再丢弃重复 MIDI（当前 `new Set` 会折叠完全重复的输入）。
4. **引入调性先验**：识别阶段读入 `keyCtx`，在 `score()` 中加一项 `inKeyBonus`（如 +30，权重需低于 `rootIsBass` 的 50，避免把转位判错）。这一项能自动修好第 6 章第 5 条的多数案例（`C6` vs `Am7/C` 在 C 大调里应选 `C6`，在 a 小调里应选 `Am7`）。
5. **与 `roman.js` 打通**：把 `analyzeInKey()` 的 `mismatch` / `outOfKeyTones` / `harmonicMinor` 反馈给识别层，形成「识别 → 级数 → 修正识别」的一轮迭代（例如 D7 在 C 大调判为 `V7/V` 后，可回填 `secondaryDominant: true`）。
6. **和弦外音剔除后再识别**：对 `extraPcs` 非空的候选，做一次「移除 1~2 个最低权重音再匹配」的搜索（组合数 ≤ 12×11/2 = 66，代价可接受），把“经过音”从 `extra` 变成真正的剔除动作。这是提升真实乐谱准确率最有效的一步。

---

## 九、附录

### 9.1 模板库速查表（按音数分组）

| 音数 | 模板（`suffix`，rank） |
| --- | --- |
| 5 | `maj9`(0) `9`(1) `m9`(2) `6/9`(3) `11`(4) `m11`(5) `13`(6) `m13`(7) |
| 4 | `maj7`(8) `7`(9) `m7`(10) `mMaj7`(11) `m7♭5`(12) `dim7`(13) `7♭5`(14) `7♯5`(15) `maj7♯5`(16) `7sus4`(17) `6`(18) `m6`(19) `add9`(20) `m(add9)`(21) |
| 3 | ``(22) `m`(23) `dim`(24) `aug`(25) `sus4`(26) `sus2`(27) |
| 2 | `5`(28)（识别路径不会用到，见 3.1 注） |

### 9.2 常用调用示例（均为实测输出）

**1) 识别 Cmaj7**

```js
analyze([60, 64, 67, 71])
// => type:'chord', fuzzy:false, alternatives:[]
//    primary: { name:'Cmaj7', suffix:'maj7', cn:'大七和弦', family:'大调',
//               chordToneNames:['C','E','G','B'], degrees:['1','3','5','7'],
//               inversion:0, inversionLabel:'原位', missingPcs:[], extraPcs:[] }
```

**2) 识别转位 C/E**（低音 E3 为最低音）

```js
analyze([52, 64, 67, 60])
// => primary: { name:'C/E', baseName:'C', inversion:1, inversionLabel:'第一转位' }
```

**3) 识别 Bm7♭5**（同时给出同音异名解释 Dm6/B）

```js
analyze([59, 62, 65, 69])
// => primary: { rootPc:11, name:'Bm7♭5', cn:'半减七和弦', family:'半减',
//               chordToneNames:['B','D','F','A'], degrees:['1','♭3','♭5/♯4','♭7'] }
//    alternatives: [ { rootPc:2, name:'Dm6/B', suffix:'m6', inversion:3,
//                       inversionLabel:'第三转位' } ]
```

**4) 模糊匹配（省略五音的属七）**

```js
analyze([60, 64, 70])
// => fuzzy:true, primary: { name:'C7', missingPcs:[7], fuzzy:true }   // 缺 G
//    alternatives: [ 'C7♭5'(缺 6), 'F#7♭5/C'(缺 6), 'C7♯5'(缺 8) ]
```

**5) 其他分支**

```js
analyze([])          // { type:'empty', notes:[] }
analyze([60])        // { type:'single', name:'C', label:'C4' }
analyze([60, 67])    // { type:'dyad', name:'C + G', interval:7,
                     //   intervalLabel:'纯四度', inversedLabel:'纯五度' }
analyze([60, 61, 62])// { type:'unknown', pcs:[0,1,2], pcsNames:['C','C#','D'] }
analyze([60, 72, 76])// { type:'dyad', name:'C + E', interval:4 }  ← 音级判据，非音数
```

### 9.3 文件与符号索引

| 文件 | 符号 | 行号 | 角色 |
| --- | --- | --- | --- |
| `src/lib/theory.js` | `SHARP` / `FLAT` | 12-13 | 音名表 |
| | `pc` / `pcName` / `midiToName` / `midiToOctave` / `midiToLabel` / `midiToFreq` | 15-20 | MIDI 与音名工具 |
| | `DEGREE` | 23 | 半音数 → 级数记号（私有） |
| | `INTERVAL_CN` | 26-29 | 半音数 → 音程名（导出） |
| | `TEMPLATES` | 35-72 | 29 条模板 + `rank` 生成 |
| | `relSet` | 75 | 相对根音音程集合（私有） |
| | `buildChord` | 77-112 | 候选对象构造 + 转位/slash |
| | `analyze` | 119-239 | 唯一识别入口 |
| | `score`（内嵌箭头函数） | 181-186 | 精确池打分 |
| | 模糊排序（内联） | 189-194 | 模糊池打分 |
| | 模块导出 | 241 | `export { TEMPLATES, INTERVAL_CN }` |
| `src/lib/roman.js` | `SCALES` | 21-41 | 大调 7 音 / 小调合并 8 音 |
| | `DIATONIC_QUALITY` | 44-50 | 调内应有性质（用于 `mismatch`） |
| | `TRIAD_FIGURE` / `SEVENTH_FIGURE` | 70-71 | 转位固定标记 |
| | `FIGURE_CN` | 73-81 | 标记中文说明 |
| | `SUFFIX_CLASS` | 87-117 | 后缀 → `{shape, quality}` |
| | `classifyChord` | 140-156 | 三和弦/七和弦归类（导出） |
| | `analyzeInKey` | 184-254 | 级数 + 转位（导出） |
| | `degreeOf` | 257-270 | 单音级数（导出） |
| | `scaleOf` | 273-279 | 调内音阶（导出） |
| | `MODE_LABEL` / 导出汇总 | 281-282 | — |
| `src/lib/diatonic.js` | `MAJOR_STEPS` / `MINOR_STEPS` | 15-16 | 自然大调 / 自然小调 |
| | `findTemplate` | 21-25 | 反查模板（严格相等，含顺序） |
| | `build` | 27-69 | 隔一音叠置生成 |
| | `diatonicChords` | 77-83 | 对外入口（导出） |
| `src/components/ChordPanel.jsx` | 分支渲染 | 27 / 36 / 52 / 70 / 81-144 | empty / single / dyad / unknown / chord |
| `src/App.jsx` | `analyze` 调用 | 115 | `analyze([...pressed], { useFlat })` |
| `scripts/check-theory.mjs` | 回归断言 | 全文 | 55 项（和弦识别 23 + 调内级数 27 + 和声小调标注 5） |

### 9.4 核对过程中发现的与注释/预期不符之处

| # | 现象 | 位置 | 影响 |
| --- | --- | --- | --- |
| 1 | 注释称「`iv` 必须升序」，实际 10 条模板非升序 | `theory.js:33` vs 37-44, 57-60 | 匹配不受影响；`degrees`/`chordToneNames` 显示顺序与转位下标语义受影响 |
| 2 | `const inverted = idx > 0;` 计算后未使用 | `theory.js:81` | 死代码，无行为影响 |
| 3 | `score()` 的 `size * 1000` 在精确池内恒为常数 | `theory.js:182,185` | 该权重对精确池排序无影响；精确池真正靠 `rootIsBass * 50` 与 `- rank`（模糊池另有公式，见 4.7） |
| 4 | `bassInChord * 10` 在精确池内恒为 10（精确匹配保证低音必在 `iv` 内），与 `size * 1000` 一样对精确池排序无影响 | `theory.js:184-185` | 精确排序实际只由 `rootIsBass * 50` 与 `- rank` 决定；`bassInChord` 只在模糊池的 tie-break 里以另一种形式（`root === bassPc`）出现 |
| 5 | 2 音模板 `5` 在识别路径中永远不可达 | `theory.js:71` vs 169 | 静态数据冗余；维护模板库时不要指望它能被识别到 |
| 6 | 双音主标签取「≤ 6 半音」一侧，纯五度显示为「纯四度」 | `theory.js:154-155` | 与谱面记法不一致，迁移时必须换算出正确音程 |
| 7 | `DEGREE` 未导出（任务书提到的可用符号实际不可 import） | `theory.js:23` | 外部需要级数记号时只能复制常量或用 `chord.degrees` |
| 8 | `FIGURES` 符号不存在，实际是 `TRIAD_FIGURE` / `SEVENTH_FIGURE` / `FIGURE_CN` | `roman.js:70-81,282` | 引用时以实际导出名为准 |
| 9 | `analyzeInKey()` 不产出副属和弦（`V7/V`）记法，只标 `mismatch` | `roman.js:242-253` | 迁移到级数输出需自行补规则（见 7.6） |
| 10 | `diatonic.findTemplate()` 要求 `iv` **逐项相等**（含顺序），而识别引擎用集合语义 | `diatonic.js:23` | 两处对「模板相等」的定义不同；新增非升序 `iv` 模板时，顺阶和弦可能查不到 |

---

## 文档版本

| 项 | 内容 |
| --- | --- |
| 版本 | v1.1 |
| 日期 | 2026-10-22 |
| 对应代码 | `src/lib/theory.js`（241 行）、`src/lib/roman.js`（282 行）、`src/lib/diatonic.js`（85 行）、`src/components/ChordPanel.jsx`（145 行）、`scripts/check-theory.mjs`（107 行） |
| 核对方式 | 通读源码 + 以 `node --input-type=module` 实跑 `analyze()` 取真实输出 + 全空间扫描（3–12 音级的全部 4017 个非空组合）+ 运行 `node scripts/check-theory.mjs`（55 项断言全 PASS） |
| 修订记录 | v1.1（2026-10-22）按 QA 核对结果修正 4.7 打分效力分析（`bassInChord` 在精确池内恒为 1、rank 极差须按音数分组）、4.9 与第 5 章的低音反例（`inversion: -1` 只在模糊结果中可达）、7.4 的 `bassPc` 读取点（4 处 + `bassActual` 警示），并收窄开篇关于“逐字核对”的措辞 |
| 未覆盖 | `src/lib/audio.js`（发声，与算法无关）、UI 样式与交互细节（见 `readme.md`） |
