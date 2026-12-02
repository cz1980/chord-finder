import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Piano, { keyboardOffset, DEFAULT_KEY_WIDTH } from './components/Piano.jsx';
import ChordPanel from './components/ChordPanel.jsx';
import Visualizer from './components/Visualizer.jsx';
import KeyPicker from './components/KeyPicker.jsx';
import { analyze, midiToLabel } from './lib/theory.js';
import { playNote, playChord, unlock } from './lib/audio.js';

const TABS = [
  { id: 'finder', label: '和弦识别' },
  { id: 'viz', label: '调性可视化' },
];

const PRESETS = [
  { name: 'C', notes: [60, 64, 67] },
  { name: 'Am', notes: [57, 60, 64] },
  { name: 'G7', notes: [55, 59, 62, 65] },
  { name: 'Fmaj7', notes: [53, 57, 60, 64] },
  { name: 'Dm7', notes: [50, 53, 57, 60] },
  { name: 'Cmaj7', notes: [48, 52, 55, 59] },
  { name: 'Bm7♭5', notes: [59, 62, 65, 69] },
  { name: 'C/E', notes: [52, 60, 64, 67] },
];

/** 支持 ?tab=viz 直达某个模块，便于分享/刷新后保持 */
const readTab = () => {
  try {
    return new URLSearchParams(window.location.search).get('tab') === 'viz' ? 'viz' : 'finder';
  } catch {
    return 'finder';
  }
};

export default function App() {
  const [tab, setTabState] = useState(readTab);
  const setTab = useCallback((id) => {
    setTabState(id);
    try {
      const url = new URL(window.location);
      url.searchParams.set('tab', id);
      window.history.replaceState(null, '', url);
    } catch {
      /* 忽略：无法写历史时不影响功能 */
    }
  }, []);
  const [startOctave, setStartOctave] = useState(3);
  const [pressed, setPressed] = useState(() => new Set());
  const [useFlat, setUseFlat] = useState(false);
  const [sound, setSound] = useState(true);
  // 调性：大调/小调 × 12 个主音 = 24 项（小调用自然+和声合并音阶）
  const [keyTonic, setKeyTonic] = useState(0);
  const [keyMode, setKeyMode] = useState('major');
  const [showSlash, setShowSlash] = useState(true);

  // 用 ref 镜像状态，避免 StrictMode 下 setState 更新函数重复执行导致重复发声
  const pressedRef = useRef(pressed);
  const soundRef = useRef(sound);
  pressedRef.current = pressed;
  soundRef.current = sound;

  const base = (startOctave + 1) * 12;

  const toggle = useCallback((midi) => {
    const next = new Set(pressedRef.current);
    const adding = !next.has(midi);
    if (adding) next.add(midi);
    else next.delete(midi);
    pressedRef.current = next;
    setPressed(next);
    if (adding && soundRef.current) playNote(midi);
  }, []);

  const clear = useCallback(() => {
    pressedRef.current = new Set();
    setPressed(new Set());
  }, []);

  const applyPreset = useCallback((notes) => {
    const next = new Set(notes);
    pressedRef.current = next;
    setPressed(next);
    if (soundRef.current) playChord(notes);
  }, []);

  const setKey = useCallback((tonic, mode) => {
    setKeyTonic(tonic);
    setKeyMode(mode);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (tab !== 'finder') return;

      const k = e.key.toLowerCase();
      if (k === 'escape' || k === 'backspace') {
        e.preventDefault();
        clear();
        return;
      }
      // 三个八度：下排 = 第一八度，上排 = 第二八度，上排 + Shift = 第三八度
      const offset = keyboardOffset(e.code, e.shiftKey);
      if (offset >= 0) {
        e.preventDefault();
        unlock();
        toggle(base + offset);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [base, clear, toggle, tab]);

  const result = useMemo(() => analyze([...pressed], { useFlat }), [pressed, useFlat]);
  const notes = useMemo(() => [...pressed].sort((a, b) => a - b), [pressed]);

  return (
    <div className="app">
      <header className="top">
        <div className="top__brand">
          <span className="top__logo">♫</span>
          <div>
            <h1>和弦查找器</h1>
            <p>在键盘上按下几个音，实时识别它们构成的和弦</p>
          </div>
        </div>

        <div className="top__ctl">
          <label className="ctl ctl--check">
            <input type="checkbox" checked={useFlat} onChange={(e) => setUseFlat(e.target.checked)} />
            <span>用降号（♭）</span>
          </label>

          <label className="ctl ctl--check">
            <input
              type="checkbox"
              checked={sound}
              onChange={(e) => {
                setSound(e.target.checked);
                if (e.target.checked) unlock();
              }}
            />
            <span>发声</span>
          </label>
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="功能切换">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`tab${tab === t.id ? ' is-active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div className="shell">
        <aside className="rail" aria-label="调性选择">
          <KeyPicker
            tonic={keyTonic}
            mode={keyMode}
            useFlat={useFlat}
            onKeyChange={setKey}
          />
        </aside>

        <div className="shell__body">
          {tab === 'viz' ? (
            <Visualizer
              tonic={keyTonic}
              mode={keyMode}
              useFlat={useFlat}
              sound={sound}
              startOctave={startOctave}
            />
          ) : (
            <main className="main">
              <section className="stage">
                <div className="stage__ctl">
                  <label className="ctl">
                    <span>起始八度</span>
                    <select
                      value={startOctave}
                      onChange={(e) => setStartOctave(Number(e.target.value))}
                    >
                      {[2, 3, 4].map((o) => (
                        <option key={o} value={o}>
                          C{o}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="ctl ctl--check" title="结果里附加 V65 (G7/B) 这样的写法">
                    <input
                      type="checkbox"
                      checked={showSlash}
                      onChange={(e) => setShowSlash(e.target.checked)}
                    />
                    <span>slash 写法</span>
                  </label>

                  <button className="btn" onClick={clear} disabled={!notes.length}>
                    清空
                  </button>
                </div>

                <Piano
                  startOctave={startOctave}
                  octaves={3}
                  keyWidth={DEFAULT_KEY_WIDTH}
                  pressed={pressed}
                  onToggle={toggle}
                  useFlat={useFlat}
                />

                <div className="bar">
                  <div className="bar__notes">
                    {notes.length === 0 ? (
                      <span className="bar__empty">尚未按下任何音</span>
                    ) : (
                      notes.map((m) => (
                        <button
                          key={m}
                          className="nchip"
                          title="点击松开"
                          onClick={() => toggle(m)}
                        >
                          {midiToLabel(m, useFlat)}
                          <span className="nchip__x">×</span>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="bar__hint">
                    琴键点击 = 按下 / 松开切换 · 电脑键盘 <kbd>Z</kbd>
                    <kbd>S</kbd>
                    <kbd>X</kbd>
                    <kbd>D</kbd>
                    <kbd>C</kbd>… 第一八度 · <kbd>Q</kbd>
                    <kbd>2</kbd>
                    <kbd>W</kbd>… 第二八度 · <kbd>Shift</kbd>+
                    <kbd>Q</kbd>
                    <kbd>2</kbd>
                    <kbd>W</kbd>… 第三八度 · <kbd>Esc</kbd> 清空
                  </div>
                </div>

                <div className="presets">
                  <span className="presets__t">试试：</span>
                  {PRESETS.map((p) => (
                    <button key={p.name} className="btn btn--ghost" onClick={() => applyPreset(p.notes)}>
                      {p.name}
                    </button>
                  ))}
                </div>
              </section>

              <aside className="side">
                <ChordPanel
                  result={result}
                  useFlat={useFlat}
                  canPlay={sound && notes.length > 0}
                  onPlayChord={() => playChord(notes)}
                  keyCtx={{ tonic: keyTonic, mode: keyMode, useFlat }}
                  showSlash={showSlash}
                />
              </aside>
            </main>
          )}
        </div>
      </div>
    </div>
  );
}
