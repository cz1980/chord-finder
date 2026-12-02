/**
 * 共用的调性选择栏（左侧栏）
 *
 * 和弦识别与调性可视化两个模块共用同一套调性状态，统一用五度圈选择，
 * 顶部不再单独提供「调」下拉，避免两处入口不同步。
 */

import CircleOfFifths from './CircleOfFifths.jsx';
import { scaleOf, MODE_LABEL } from '../lib/roman.js';
import { pc, pcName } from '../lib/theory.js';

/** 关系调：大调 -> 上方小三度找小调；小调 -> 下方小三度找大调 */
export const relativeTonic = (tonic, mode) =>
  mode === 'minor' ? pc(tonic + 3) : pc(tonic + 9);

export default function KeyPicker({ tonic, mode, useFlat, onKeyChange }) {
  const scale = scaleOf(tonic, mode, useFlat);
  const relTonic = relativeTonic(tonic, mode);
  const relName = `${pcName(relTonic, useFlat)}${mode === 'major' ? 'm' : ''}`;

  return (
    <div className="rail__body">
      <CircleOfFifths tonic={tonic} mode={mode} useFlat={useFlat} onSelect={onKeyChange} />

      <div className="rail__head">
        <span className="rail__name">
          {pcName(tonic, useFlat)}
          {mode === 'minor' ? 'm' : ''}
        </span>
        <span className="rail__mode">{MODE_LABEL[mode]}</span>
      </div>
      <div className="rail__rel">
        关系{mode === 'major' ? '小调' : '大调'}&nbsp;{relName}
      </div>

      <div className="rail__scale">
        <span className="row__k">调内音</span>
        <div className="row__v">
          {scale.map((d) => (
            <span key={d.semi} className="chip chip--accent" title={`${d.acc}${d.deg} 级`}>
              {d.name}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
