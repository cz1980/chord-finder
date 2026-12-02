/**
 * 调性可视化模块
 *
 * 调性由左侧共用的五度圈选择（不在此重复），本模块只负责：
 * 一个八度的钢琴高亮 + 顺阶和弦列表 + 自定义和弦控件。
 * 顺阶和弦点击与自定义和弦下拉共用同一个 selected（rootPc + iv）驱动高亮。
 */

import { useMemo, useState } from 'react';
import Piano, { DEFAULT_KEY_WIDTH } from './Piano.jsx';
import { diatonicChords } from '../lib/diatonic.js';
import { scaleOf, MODE_LABEL } from '../lib/roman.js';
import { pcName, TEMPLATES, SHARP, FLAT, midiToName } from '../lib/theory.js';
import { playChord, playNote } from '../lib/audio.js';

const TPL_BY_SUFFIX = new Map(TEMPLATES.map((t) => [t.suffix, t]));

/** 自定义和弦可选类型（按常用度排序） */
const CUSTOM_TYPES = [
  '', 'm', 'dim', 'aug', 'sus4', 'sus2',
  'maj7', '7', 'm7', 'mMaj7', 'm7♭5', 'dim7', '7sus4',
  '6', 'm6', 'add9', 'maj9', '9', 'm9',
]
  .map((s) => TPL_BY_SUFFIX.get(s))
  .filter(Boolean);

const typeLabel = (t) => (t.suffix ? `${t.cn}（${t.suffix}）` : t.cn);

/** 键盘跨度：三个八度（两个模块共用） */
const OCTAVES = 3;

export default function Visualizer({ tonic, mode, useFlat, sound, startOctave = 3 }) {
  // selected: { rootPc, suffix, iv, cn?, roman? } —— 只存音级，名称随 useFlat 实时派生
  const [sel, setSel] = useState(null);
  const [customRoot, setCustomRoot] = useState(0);
  const [customSuffix, setCustomSuffix] = useState('');

  const base = (startOctave + 1) * 12;
  const names = useFlat ? FLAT : SHARP;

  const scale = useMemo(() => scaleOf(tonic, mode, useFlat), [tonic, mode, useFlat]);
  const degreeMap = useMemo(
    () => new Map(scale.map((d) => [d.pcValue, `${d.acc}${d.deg}`])),
    [scale]
  );
  const { triads, sevenths } = useMemo(
    () => diatonicChords(tonic, mode, useFlat),
    [tonic, mode, useFlat]
  );

  // 音阶高亮：三个八度内所有调内音都点亮（每个八度重复一次），级数标签按音级给出
  const scalePcs = useMemo(
    () => new Set(scale.map((d) => (((tonic + d.semi) % 12) + 12) % 12)),
    [scale, tonic]
  );
  const scaleMidis = useMemo(() => {
    if (sel) return null;
    const out = [];
    for (let s = 0; s < OCTAVES * 12; s++) if (scalePcs.has((base + s) % 12)) out.push(base + s);
    return out;
  }, [sel, scalePcs, base]);
  // 音阶与和弦高亮互斥：未选和弦时只亮音阶，选中和弦后只亮这一组和弦音
  const chordMidis = sel ? sel.iv.map((i) => base + sel.rootPc + i) : null;
  const rootMidi = sel ? base + sel.rootPc : null;
  const chordName = sel ? `${pcName(sel.rootPc, useFlat)}${sel.suffix}` : null;
  const chordNotes = chordMidis ? chordMidis.map((m) => midiToName(m, useFlat)) : null;

  const midisOf = (rootPc, iv) => iv.map((i) => base + rootPc + i);

  const pick = (rootPc, suffix, iv, extra = {}) => {
    const same = sel && sel.rootPc === rootPc && sel.suffix === suffix;
    if (same) {
      setSel(null);
      return;
    }
    setSel({ rootPc, suffix, iv, ...extra });
    if (sound) playChord(midisOf(rootPc, iv));
  };

  const pickDiatonic = (c) => {
    pick(c.rootPc, c.suffix, c.iv, { cn: c.cn, roman: c.roman });
    setCustomRoot(c.rootPc);
    setCustomSuffix(c.suffix);
  };

  const applyCustom = (rootPc, suffix) => {
    setCustomRoot(rootPc);
    setCustomSuffix(suffix);
    const t = TPL_BY_SUFFIX.get(suffix);
    if (!t) return;
    pick(rootPc, suffix, t.iv, { cn: t.cn });
  };

  const isActive = (c) => !!sel && sel.rootPc === c.rootPc && sel.suffix === c.suffix;

  const renderList = (list) => (
    <div className="dlist">
      {list.map((c) => (
        <button
          key={c.id}
          type="button"
          className={`dcard${isActive(c) ? ' is-active' : ''}`}
          onClick={() => pickDiatonic(c)}
          title={`${c.rootName} ${c.cn} · ${c.noteNames.join(' ')} · ${c.figure}`}
        >
          <span className="dcard__roman">{c.roman}</span>
          <span className="dcard__name">{c.name}</span>
          <span className="dcard__notes">{c.noteNames.join(' ')}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="viz">
      <section className="viz__kb">
        <div className="viz__kbHead">
          <span className="viz__kbTitle">
            {pcName(tonic, useFlat)} {MODE_LABEL[mode]} · 调内音阶
          </span>
          <span className="viz__lg viz__lg--tip">
            键面数字 = 音阶级数{mode === 'minor' && ' · 含和声小调导音'} · 选中和弦后只看和弦音
          </span>
        </div>

        <Piano
          startOctave={startOctave}
          octaves={OCTAVES}
          keyWidth={DEFAULT_KEY_WIDTH}
          useFlat={useFlat}
          scaleMidis={scaleMidis}
          chordMidis={chordMidis}
          rootMidi={rootMidi}
          degreeMap={degreeMap}
          showCaps={false}
          onToggle={(m) => sound && playNote(m)}
        />

        <div className="viz__legend">
          <span className="viz__lg">
            <i className="viz__sw viz__sw--scale" />
            调内音
          </span>
          <span className="viz__lg">
            <i className="viz__sw viz__sw--chord" />
            和弦音
          </span>
          <span className="viz__lg">
            <i className="viz__sw viz__sw--root" />
            根音
          </span>
          <span className="viz__lg viz__lg--tip">点击琴键试听</span>
        </div>
      </section>

      <div className="viz__panels">
        <section className="panel viz__panel">
          <h3 className="viz__h3">
            顺阶和弦
            <span className="viz__h3sub">点击高亮</span>
          </h3>
          <div className="viz__group">
            <span className="viz__gt">三和弦</span>
            {renderList(triads)}
          </div>
          <div className="viz__group">
            <span className="viz__gt">七和弦</span>
            {renderList(sevenths)}
          </div>
        </section>

        <section className="panel viz__panel">
          <h3 className="viz__h3">
            自定义和弦
            <span className="viz__h3sub">与左侧列表共用高亮</span>
          </h3>

          <div className="custom">
            <label className="ctl">
              <span>根音</span>
              <select
                value={customRoot}
                onChange={(e) => applyCustom(Number(e.target.value), customSuffix)}
              >
                {names.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="ctl ctl--wide">
              <span>类型</span>
              <select
                value={customSuffix}
                onChange={(e) => applyCustom(customRoot, e.target.value)}
              >
                {CUSTOM_TYPES.map((t) => (
                  <option key={t.suffix || 'maj'} value={t.suffix}>
                    {typeLabel(t)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="custom__out">
            {sel ? (
              <>
                <div className="custom__name">{chordName}</div>
                <div className="custom__sub">
                  {sel.cn} · {chordNotes.join(' ')}
                  {sel.roman && <> · 级数 {sel.roman}</>}
                </div>
                <div className="custom__acts">
                  <button
                    className="btn btn--play"
                    onClick={() => playChord(chordMidis)}
                    disabled={!sound}
                  >
                    试听
                  </button>
                  <button className="btn btn--ghost" onClick={() => setSel(null)}>
                    清除高亮
                  </button>
                </div>
              </>
            ) : (
              <p className="viz__empty">选择根音与类型，或点击左侧顺阶和弦</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
