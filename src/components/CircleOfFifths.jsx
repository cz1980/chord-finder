/**
 * 可交互五度圈
 *
 * 外圈 = 12 个大调（顺时针每格上行纯五度），内圈 = 各自的关系小调（主音下方小三度）。
 * 点击任一扇区即切换调性；当前选中的调高亮，其关系调做弱高亮提示。
 */

import { pc, pcName } from '../lib/theory.js';

/** 顺时针：C G D A E B F# C# G# D# A# F */
export const CIRCLE_PCS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];

const CX = 180;
const CY = 180;
const R_OUT = 172; // 外圈外径
const R_MAJ_IN = 132; // 外圈内径
const R_MIN_OUT = 127; // 内圈外径
const R_MIN_IN = 90; // 内圈内径
const GAP = 1.3; // 扇区间隙（度）
const R_MAJ_LABEL = 152;
const R_MIN_LABEL = 109;
const R_HUB = 84;

const fmt = (n) => Math.round(n * 100) / 100;

/** deg = 从 12 点方向顺时针的角度 */
const polar = (r, deg) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
};

function sectorPath(rIn, rOut, d0, d1) {
  const [x1, y1] = polar(rOut, d0);
  const [x2, y2] = polar(rOut, d1);
  const [x3, y3] = polar(rIn, d1);
  const [x4, y4] = polar(rIn, d0);
  return [
    `M ${fmt(x1)} ${fmt(y1)}`,
    `A ${rOut} ${rOut} 0 0 1 ${fmt(x2)} ${fmt(y2)}`,
    `L ${fmt(x3)} ${fmt(y3)}`,
    `A ${rIn} ${rIn} 0 0 0 ${fmt(x4)} ${fmt(y4)}`,
    'Z',
  ].join(' ');
}

const minorPcAt = (i) => pc(CIRCLE_PCS[i] + 9);

export default function CircleOfFifths({ tonic, mode, useFlat, onSelect }) {
  // 当前调落在哪一个扇区（大调直接比主音，小调比关系小调的主音）
  const activeIdx = CIRCLE_PCS.findIndex((p, i) =>
    mode === 'major' ? p === tonic : minorPcAt(i) === tonic
  );

  const ring = (i, isMinor) => {
    const center = i * 30;
    const d0 = center - 15 + GAP;
    const d1 = center + 15 - GAP;
    return isMinor
      ? sectorPath(R_MIN_IN, R_MIN_OUT, d0, d1)
      : sectorPath(R_MAJ_IN, R_OUT, d0, d1);
  };

  const labelPos = (i, isMinor) => polar(isMinor ? R_MIN_LABEL : R_MAJ_LABEL, i * 30);

  const seg = (i, isMinor) => {
    const t = isMinor ? minorPcAt(i) : CIRCLE_PCS[i];
    const selected = i === activeIdx && (isMinor ? mode === 'minor' : mode === 'major');
    const related = i === activeIdx && !selected; // 关系大小调：弱高亮
    const name = isMinor ? `${pcName(t, useFlat)}m` : pcName(t, useFlat);
    const [lx, ly] = labelPos(i, isMinor);
    const cls = [
      'cof__seg',
      isMinor ? 'cof__seg--minor' : 'cof__seg--major',
      selected ? 'is-selected' : '',
      related ? 'is-related' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <g
        key={`${isMinor ? 'm' : 'M'}${i}`}
        className={cls}
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        aria-label={`${name} ${isMinor ? '小调' : '大调'}`}
        onClick={() => onSelect(t, isMinor ? 'minor' : 'major')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(t, isMinor ? 'minor' : 'major');
          }
        }}
      >
        <path d={ring(i, isMinor)} />
        <text x={fmt(lx)} y={fmt(ly)} className="cof__label" dominantBaseline="central">
          {name}
        </text>
      </g>
    );
  };

  const relIdx = activeIdx >= 0 ? activeIdx : 0;
  const relName =
    mode === 'major'
      ? `${pcName(minorPcAt(relIdx), useFlat)}m`
      : pcName(CIRCLE_PCS[relIdx], useFlat);

  return (
    <div className="cof">
      <svg viewBox="0 0 360 360" className="cof__svg" role="group" aria-label="五度圈">
        <circle cx={CX} cy={CY} r={R_OUT} className="cof__ring" />
        <circle cx={CX} cy={CY} r={R_MAJ_IN} className="cof__ring" />
        <circle cx={CX} cy={CY} r={R_MIN_OUT} className="cof__ring" />
        <circle cx={CX} cy={CY} r={R_MIN_IN} className="cof__ring" />

        {CIRCLE_PCS.map((_, i) => seg(i, false))}
        {CIRCLE_PCS.map((_, i) => seg(i, true))}

        <circle cx={CX} cy={CY} r={R_HUB} className="cof__hub" />
        <text x={CX} y={CY - 16} className="cof__hubName" dominantBaseline="central">
          {pcName(tonic, useFlat)}
          {mode === 'minor' ? 'm' : ''}
        </text>
        <text x={CX} y={CY + 12} className="cof__hubMode" dominantBaseline="central">
          {mode === 'minor' ? '小调' : '大调'}
        </text>
        <text x={CX} y={CY + 34} className="cof__hubRel" dominantBaseline="central">
          关系{mode === 'major' ? '小调' : '大调'} {relName}
        </text>
      </svg>

      <div className="cof__legend">
        <span className="cof__lg">
          <i className="cof__sw cof__sw--major" />
          大调
        </span>
        <span className="cof__lg">
          <i className="cof__sw cof__sw--minor" />
          关系小调
        </span>
        <span className="cof__lg cof__lg--tip">点击切换调性</span>
      </div>
    </div>
  );
}
