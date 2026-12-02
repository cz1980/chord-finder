# 和弦查找器（chord-finder）

基于 React + Vite 的浏览器端和弦工具：在虚拟钢琴上按下音符实时识别和弦，并提供「调性可视化」面板，用五度圈选调、查看调内音阶与顺阶和弦。纯前端实现，无后端、无音频资源文件（钢琴音色由 Web Audio 实时合成）。

## 界面预览

**和弦识别** — 点击琴键或使用电脑键盘输入音符，实时识别三和弦、七和弦及扩展和弦，支持转位 slash 记法与试听。

![和弦识别界面](docs/screenshots/chord-recognition.png)

**调性可视化** — 五度圈选调，查看三个八度内的音阶高亮、罗马级数、顺阶三和弦与七和弦，以及自定义和弦。

![调性可视化界面](docs/screenshots/key-visualization.png)

## 快速开始

需要 Node.js 18+：

```bash
npm install
npm run dev       # 打开终端提示的本地地址
npm test          # 55 项乐理引擎断言
npm run build     # 构建到 dist/
```

Windows 用户可直接双击 `start.bat` 启动开发服务器；`build.bat` 可打包出单文件桌面版 `release/ChordFinder.exe`（需 Go + Wails，见第 9 节）。

---

## 1. 运行与构建

```bash
npm install      # 安装依赖
npm run dev      # 开发服务器（默认 5173，被占用时自动顺延），可用 start.bat 一键启动
npm run build    # 产物输出到 dist/
npm run preview  # 本地预览构建产物
npm test         # 乐理引擎回归测试（scripts/check-theory.mjs，55 项断言）
build.bat        # 打包 Windows 桌面版 exe（Wails），输出 release\ChordFinder.exe
```

技术栈：React 18 + Vite 5，无 UI 框架，样式全部在 `src/styles.css`（深色主题，CSS 变量定义于 `:root`）。

---

## 2. 目录结构

```
src/
├─ main.jsx                    入口
├─ App.jsx                     全局状态 + 标签页 + 页面骨架（左栏 / 模块区）
├─ styles.css                  全部样式（含键盘三层高亮、五度圈、紧凑布局）
├─ lib/
│  ├─ theory.js                音名/MIDI 工具 + 和弦识别引擎（模板匹配 + 模糊匹配）
│  ├─ roman.js                 调内级数分析（罗马数字、转位标记、音阶定义）
│  ├─ diatonic.js              顺阶三和弦 / 七和弦生成
│  └─ audio.js                 Web Audio 合成钢琴音色（playNote / playChord）
└─ components/
   ├─ Piano.jsx                虚拟钢琴键盘（跨度可配，高亮按 MIDI 精确匹配）
   ├─ ChordPanel.jsx           识别结果面板
   ├─ RomanPanel.jsx           调内级数展示
   ├─ KeyPicker.jsx            共用调性选择栏（五度圈 + 当前调信息）
   ├─ CircleOfFifths.jsx       可交互五度圈（SVG）
   └─ Visualizer.jsx           调性可视化模块（键盘 + 顺阶和弦 + 自定义和弦）

docs/
└─ chord-recognition.md        和弦识别核心算法技术文档（算法拆解 + 乐谱场景迁移方案）
```

> 要做「乐谱中的和弦识别」请先读 `docs/chord-recognition.md`：它逐行对应当前实现（含打分公式的真实效力、模糊匹配阈值、转位判定），并给出 MusicXML/MIDI 事件模型、时间切片、低音判定、置信度与评测指标的落地方案。

---

## 3. 页面结构

```
┌ 顶栏：标题 ｜ 全局控件（用降号♭ / 发声）
├ 标签页：和弦识别 ｜ 调性可视化        （?tab=viz 可直达并保持）
└ 主体 = 左栏(320px) + 右侧模块
   ├ 左栏 KeyPicker：五度圈 + 当前调 + 关系调 + 调内音      ← 两个模块共用
   └ 右侧：
      · 和弦识别：模块工具栏(起始八度/slash/清空) + 三八度键盘 + 按下音列表 + 预设 ｜ 识别结果面板
      · 调性可视化：三八度键盘（音阶/和弦高亮） ｜ 顺阶和弦列表 + 自定义和弦控件
```

### 关键设计决定

- **调性只有一个入口**：两个模块共用同一份 `keyTonic / keyMode` 状态，统一通过五度圈选择，顶栏不再提供「调」下拉。
- **模块专属控件不下沉到全局**：起始八度、slash 写法、清空只属于和弦识别模块，放在其模块工具栏内。
- **两个模块的键盘外观一致**：均为三个八度（36 键 / 21 个白键）、同一键宽（`Piano.DEFAULT_KEY_WIDTH`），可视化模块跟随「起始八度」设置。

---

## 4. 核心逻辑

### 4.1 和弦识别（theory.js）

1. 按下的 MIDI 取 `mod 12` 去重得到音级集合；
2. 依次假设 12 个音为根音，旋转成「相对根音的音程集合」；
3. 与 `TEMPLATES` 模板库做集合相等匹配（九/十一/十三 > 七 > 三和弦优先），完全匹配失败时按命中率 ≥ 70% 做模糊匹配（提示省略音/附加音）；
4. 用最低音判断转位，输出 `C/E` 式 slash 记法（可关闭）。

### 4.2 调内级数（roman.js）

- 音阶定义：大调 7 音；小调使用「自然 + 和声」合并音阶（♭7 与 ♮7 并存，共 8 音）；
- 输出罗马数字 + 转位标记（`V6 / V64 / V65 / V43 / V42` 为固定转位记号），并标注和声小调特征音、借用和弦、调外音、性质不符等提示。

### 4.3 顺阶和弦（diatonic.js）

在音阶内「隔一音叠置」生成每个级数的三和弦与七和弦，回查 `TEMPLATES` 得到后缀与中文名，再复用 `analyzeInKey` 求级数记号。七和弦级数区分 `Imaj7`（大七）与 `V7`（属七）。小调按**自然小调**生成顺阶和弦。

### 4.4 五度圈（CircleOfFifths.jsx）

顺时针 `C G D A E B F# C# G# D# A# F`（`CIRCLE_PCS`），内圈为各调关系小调（主音 +9 半音）。点击任一扇区切换调性；选中扇区高亮，同扇区的关系调弱高亮；中心显示当前调名。

---

## 5. 键盘高亮规则（重要）

高亮按**具体 MIDI 音高**精确匹配，而不是按音级（pitch class）匹配——因此一个和弦只点亮一组音（如 C 和弦只亮一组 C-E-G），不会把键盘上所有同名音都点亮。

三种高亮**互斥**，同一时刻只呈现一种：

| 状态 | 键盘表现 |
| --- | --- |
| 未选和弦（音阶模式） | 在三个八度内点亮该调所有调内音（每个八度重复一遍），键面显示级数 1–7 / ♭3…，无其他高亮 |
| 选中和弦 | 只亮这一组和弦音（根音橙色、其余琥珀色），音阶高亮与级数数字全部隐藏 |
| 和弦识别模块 | 只显示按下状态（琥珀色按下态），不参与音阶/和弦高亮 |

选中来源共用：点击顺阶和弦卡片与操作自定义和弦下拉走同一个 `selected`（`rootPc + suffix + iv`），互相同步；再次点击同一和弦取消选中（恢复音阶显示）。

---

## 6. 交互细节

- 琴键点击 = 按下/松开；电脑键盘分三档（键位用 `KeyboardEvent.code` 匹配，与键盘布局/输入法无关，`Piano.keyboardOffset`）：
  - 第一八度：`Z S X D C V G B H N J M`
  - 第二八度：`Q 2 W 3 E R 5 T 6 Y 7 U`
  - 第三八度：上述上排键 + `Shift`（键面标注 `⇧Q`）
  - `Esc/Backspace` 清空（仅和弦识别页生效）。
- 开启「发声」后：按琴键发单音，选中和弦自动试听，识别面板可重播当前按下的和弦。
- 标签页状态写入 URL（`?tab=viz`），刷新/分享后保持。
- 识别结果面板设 `min-height: 620px`（宽视口），配合 `html { scrollbar-gutter: stable }`，内容增减时页面不抖动。

---

## 7. 验证方式

1. `npm run build` —— 构建零报错；
2. `npm test` —— 乐理引擎 55 项断言（识别 + 级数 + 转位 + 和声小调标注）；
3. 结构冒烟 —— 用 esbuild 将 JSX 打包为 CJS，`react-dom/server` 渲染后断言 DOM 结构（扇区数、琴键数、高亮数量、卡片数、键盘映射等 26 项）：
   ```bash
   node_modules/.bin/esbuild.cmd scripts/_tmp-ssr.jsx --bundle --platform=node \
     --format=cjs --jsx=automatic --outfile=_tmp-ssr.cjs   # 必须用 cjs，esm 会报 Dynamic require
   node _tmp-ssr.cjs
   ```
4. 视觉冒烟 —— 无头 Edge 截图人工核对：
   ```bash
   msedge.exe --headless=new --disable-gpu --hide-scrollbars \
     --virtual-time-budget=4000 --window-size=1400,1100 \
     --screenshot=out.png "http://localhost:5174/?tab=viz"
   ```

---

## 8. 已知限制

- 小调顺阶和弦按自然小调生成；需要和声小调的 V / vii° 时用自定义和弦控件单独选择。
- 小调音阶高亮沿用合并音阶口径（♭7 与 ♮7 同时出现在调内音列表中）。
- 音名拼写由「用降号♭」开关统一控制（如 F♯/G♭、C♯/D♭），不做调号级的 Enharmonic 优化。
- 自定义和弦试听固定在「起始八度」的音区内原位演奏，不含转位/把位选择。
- 电脑键盘只有两排可用字母，三个八度靠「上排 + Shift」补足第三档，键面以 `⇧` 前缀标注。

---

## 9. 桌面版（Wails）打包

本项目是纯前端应用，不需要后端进程。桌面版用 **Wails v2** 起一个原生窗口（内嵌 WebView2）加载前端，`npm run build` 的 `dist/` 会通过 Go `embed` 编进 exe，因此**产物只有一个 exe，双击即用**，不依赖 Node、浏览器、端口或外部资源目录。

### 9.1 目录变化

```
main.go                    Wails 入口：窗口参数 + 内嵌 dist 静态资源服务
wails.json                 构建配置（前端构建命令、产物名、版本信息）
go.mod / go.sum            Go 模块（依赖 wails v2）
build/
├─ appicon.png             应用图标源图
└─ windows/icon.ico        写入 exe 的图标 + 清单/wails 资源
build.bat                  一键打包脚本（安装依赖 → 构建 → 复制到 release）
release/ChordFinder.exe    交付产物（.gitignore 已忽略）
```

### 9.2 环境要求

| 依赖 | 说明 |
| --- | --- |
| Go ≥ 1.21 | 本机便携安装于 `C:\Users\Administrator\tools\go`（无需改系统 PATH，`build.bat` 内已配置） |
| Wails CLI v2 | `go install github.com/wailsapp/wails/v2/cmd/wails@latest`，位于 `%USERPROFILE%\go\bin` |
| Node ≥ 18 | 构建前端 |
| WebView2 Runtime | Win10 1803+ / Win11 通常已自带；缺失时应用会提示下载 |

### 9.3 打包与运行

```bash
build.bat                                      # 一键打包，产物 release\ChordFinder.exe
```

或手动执行：

```bash
wails build -clean -skipbindings -platform windows/amd64 -ldflags "-w -s"
# 产物：build\bin\ChordFinder.exe
```

窗口默认最大化启动（`WindowStartState: options.Maximised`），标题「和弦查找器」，深色主题；重复双击不会开出第二个窗口（`SingleInstanceLock`）。

### 9.4 与 `start.bat`（开发模式）的区别

| | `start.bat` | `release\ChordFinder.exe` |
| --- | --- | --- |
| 运行方式 | `npm run dev` 起 Vite 服务，额外打开系统浏览器 | 原生窗口，内嵌资源，无服务、无端口 |
| 依赖 | Node + 源码 + node_modules | 仅 exe（+ 系统 WebView2） |
| 用途 | 改代码热更新 | 分发 / 日常使用 |
