import { pcName } from '../lib/theory.js';
import RomanPanel, { SingleDegree } from './RomanPanel.jsx';

function Badge({ children, tone = 'default' }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

function Chips({ label, items, tone }) {
  if (!items || !items.length) return null;
  return (
    <div className="row">
      <span className="row__k">{label}</span>
      <div className="row__v">
        {items.map((it, i) => (
          <span key={i} className={`chip ${tone ? `chip--${tone}` : ''}`}>
            {it}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function ChordPanel({ result, useFlat, onPlayChord, canPlay, keyCtx, showSlash = true }) {
  const key = keyCtx || { tonic: 0, mode: 'major', useFlat };

  if (!result || result.type === 'empty') {
    return (
      <div className="panel panel--empty">
        <div className="panel__ghost">?</div>
        <p>点击琴键（或按电脑键盘）按下音符，至少 3 个音即可识别和弦。</p>
      </div>
    );
  }

  if (result.type === 'single') {
    return (
      <div className="panel">
        <div className="panel__eyebrow">单音</div>
        <div className="panel__name panel__name--single">{result.name}</div>
        <div className="panel__sub">{result.label}</div>
        <SingleDegree
          midi={result.bass}
          tonic={key.tonic}
          mode={key.mode}
          useFlat={useFlat}
        />
      </div>
    );
  }

  if (result.type === 'dyad') {
    return (
      <div className="panel">
        <div className="panel__eyebrow">音程</div>
        <div className="panel__name panel__name--single">{result.name}</div>
        <div className="panel__sub">
          {result.interval} 个半音 · {result.intervalLabel}
          <span className="panel__dim">（转回：{result.inversedLabel}）</span>
        </div>
        {canPlay && (
          <button className="btn btn--play" onClick={onPlayChord}>
            试听
          </button>
        )}
      </div>
    );
  }

  if (result.type === 'unknown') {
    return (
      <div className="panel">
        <div className="panel__eyebrow">无法识别</div>
        <div className="panel__name panel__name--unknown">未匹配到已知和弦</div>
        <Chips label="按下音级" items={result.pcsNames} />
        <p className="panel__hint">试试调整某个音，或补上三音/七音。</p>
      </div>
    );
  }

  const c = result.primary;
  const isSlash = c.name.includes('/');

  return (
    <div className="panel">
      <div className="panel__eyebrow">
        <Badge tone="accent">{c.family}</Badge>
        <span className="panel__cn">{c.cn}</span>
        {result.fuzzy && <Badge tone="warn">近似匹配</Badge>}
      </div>

      <div className="panel__name">
        {c.name}
        {isSlash && <span className="panel__slash">slash chord</span>}
      </div>

      <div className="panel__sub">
        根音 <b>{pcName(c.rootPc, useFlat)}</b> · {c.inversionLabel}
        {c.inversion > 0 && <span className="panel__dim">（低音 {pcName(c.chordTonePcs[c.inversion], useFlat)}）</span>}
      </div>

      <div className="rows">
        <Chips label="和弦音" items={c.chordToneNames} tone="accent" />
        <Chips label="音级构成" items={c.degrees} />
        <Chips label="实际按下" items={result.noteLabels} />
        {c.missingPcs.length > 0 && (
          <Chips label="省略音" items={c.missingPcs.map((p) => pcName(p, useFlat))} tone="warn" />
        )}
        {c.extraPcs.length > 0 && (
          <Chips label="额外音" items={c.extraPcs.map((p) => pcName(p, useFlat))} tone="warn" />
        )}
      </div>

      <RomanPanel
        chord={c}
        tonic={key.tonic}
        mode={key.mode}
        useFlat={useFlat}
        showSlash={showSlash}
      />

      <div className="panel__actions">
        {canPlay && (
          <button className="btn btn--play" onClick={onPlayChord}>
            试听和弦
          </button>
        )}
      </div>

      {result.alternatives.length > 0 && (
        <div className="alts">
          <div className="alts__t">其他可能的解释</div>
          <div className="alts__list">
            {result.alternatives.map((a) => (
              <div key={a.key} className="alts__item">
                <b>{a.name}</b>
                <span>{a.cn}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
