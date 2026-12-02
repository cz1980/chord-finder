import { analyzeInKey, degreeOf, scaleOf, MODE_LABEL, QUALITY_CN } from '../lib/roman.js';
import { pcName } from '../lib/theory.js';

function Tag({ children, tone = 'default', title }) {
  return (
    <span className={`badge badge--${tone}`} title={title}>
      {children}
    </span>
  );
}

export function KeyScaleLine({ tonic, mode, useFlat }) {
  const scale = scaleOf(tonic, mode, useFlat);
  return (
    <div className="row">
      <span className="row__k">调内音</span>
      <div className="row__v">
        {scale.map((d) => (
          <span key={d.semi} className="chip" title={`${d.acc}${d.deg} 级`}>
            {d.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 单音：显示它在调内是第几级音 */
export function SingleDegree({ midi, tonic, mode, useFlat }) {
  const d = degreeOf(midi, { tonic, mode, useFlat });
  return (
    <div className="roman roman--mini">
      <div className="roman__head">
        <span className="roman__key">
          {pcName(tonic, useFlat)} {MODE_LABEL[mode]}
        </span>
        <span className="roman__title">调内音级</span>
      </div>
      <div className="roman__big">{d.inKey ? d.label : '—'}</div>
      <div className="roman__sub">
        {d.inKey ? (
          <>
            第 {d.label} 级音
            <span className="panel__dim">（{d.roman}）</span>
          </>
        ) : (
          '该音不在当前调的音阶内'
        )}
      </div>
    </div>
  );
}

export default function RomanPanel({ chord, tonic, mode, useFlat, showSlash = true }) {
  const info = analyzeInKey(chord, { tonic, mode, useFlat });
  if (!info) return null;

  return (
    <div className="roman">
      <div className="roman__head">
        <span className="roman__key">
          {pcName(tonic, useFlat)} {MODE_LABEL[mode]}
        </span>
        <span className="roman__title">调内级数</span>
      </div>

      {info.roman ? (
        <>
          <div className="roman__big">{info.roman}</div>
          {showSlash && <div className="roman__slash">{info.slash}</div>}

          <div className="roman__sub">
            {info.degreeText} 级 · {info.figureCn ?? '非和弦低音'}
            {info.bassName && (
              <>
                {' '}
                · 低音 <b>{info.bassName}</b>
              </>
            )}
            {info.harmonicMinor && ' · 含导音'}
          </div>

          <div className="roman__tags">
            <Tag tone="accent">
              {info.shape === 'seventh' || info.isSeventh ? '七和弦' : info.shape === 'triad' ? '三和弦' : '其它结构'}
            </Tag>
            {info.harmonicMinor && <Tag tone="hm">和声小调</Tag>}
            {info.borrowed && <Tag tone="warn">借用和弦</Tag>}
            {info.mismatch && (
              <Tag tone="warn" title={`调内自然音和弦应为 ${info.expectedText}`}>
                性质不符（应为 {info.expectedText}）
              </Tag>
            )}
            {info.outOfKeyTones.length > 0 && (
              <Tag tone="warn">调外音 {info.outOfKeyTones.join('、')}</Tag>
            )}
            {info.inversion === -1 && <Tag tone="warn">非和弦低音</Tag>}
          </div>

          {info.mismatch && (
            <p className="roman__hint">
              根音在调内，但性质是{QualityText(info.quality)}：调内自然音和弦应为{' '}
              <b>{info.expectedText}</b>。常见于副属和弦或调式互换。
            </p>
          )}
          {!info.inKey && info.reason && <p className="roman__hint">{info.reason}</p>}
          {info.shape === 'other' && (
            <p className="roman__hint">
              非标准三/七和弦，转位标记按低音在和弦中的位置推算。
            </p>
          )}
        </>
      ) : (
        <>
          <div className="roman__big roman__big--none">—</div>
          <div className="roman__sub">{info.reason}</div>
          {info.outOfKeyTones.length > 0 && (
            <div className="roman__tags">
              <Tag tone="warn">调外音 {info.outOfKeyTones.join('、')}</Tag>
            </div>
          )}
        </>
      )}

      <div className="roman__scale">
        <KeyScaleLine tonic={tonic} mode={mode} useFlat={useFlat} />
      </div>
    </div>
  );
}

function QualityText(q) {
  return QUALITY_CN[q ?? 'null'] || '';
}
