/**
 * 乐理工具 + 和弦识别引擎
 *
 * 识别思路：
 *  1. 把按下的 MIDI 音高 mod 12 去重，得到「音级集合」(pitch class set)
 *  2. 依次假设 12 个音中的每一个为根音，把音级集合旋转成「相对根音的音程集合」
 *  3. 与和弦模板库做集合相等匹配；音数多的模板优先（七和弦 > 三和弦）
 *  4. 用「最低按下音」判断转位，输出 C/E 这类 slash 记法
 *  5. 无完全匹配时退化为模糊匹配，给出「省略某音 / 附加某音」的候选
 */

export const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export const pc = (m) => ((m % 12) + 12) % 12;
export const pcName = (p, useFlat = false) => (useFlat ? FLAT : SHARP)[pc(p)];
export const midiToName = (m, useFlat = false) => pcName(pc(m), useFlat);
export const midiToOctave = (m) => Math.floor(m / 12) - 1;
export const midiToLabel = (m, useFlat = false) => `${midiToName(m, useFlat)}${midiToOctave(m)}`;
export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** 半音数 -> 音级记号（相对根音） */
const DEGREE = ['1', '♭2', '2', '♭3', '3', '4', '♭5/♯4', '5', '♯5/♭6', '6', '♭7', '7'];

/** 半音数 -> 音程名称（双音用） */
const INTERVAL_CN = [
  '同音', '小二度', '大二度', '小三度', '大三度', '纯四度',
  '三全音', '纯五度', '小六度', '大六度', '小七度', '大七度',
];

/**
 * 和弦模板库。数组顺序即同音数内的优先级（越靠前越常用）。
 * iv 必须升序；suffix 为空表示大三和弦。
 */
const TEMPLATES = [
  // ---- 五音（九 / 十一 / 十三）----
  { iv: [0, 4, 7, 11, 2], suffix: 'maj9', cn: '大九和弦', family: '大调' },
  { iv: [0, 4, 7, 10, 2], suffix: '9', cn: '属九和弦', family: '属' },
  { iv: [0, 3, 7, 10, 2], suffix: 'm9', cn: '小九和弦', family: '小调' },
  { iv: [0, 4, 7, 9, 2], suffix: '6/9', cn: '六九和弦', family: '大调' },
  { iv: [0, 4, 7, 10, 5], suffix: '11', cn: '属十一和弦', family: '属' },
  { iv: [0, 3, 7, 10, 5], suffix: 'm11', cn: '小十一和弦', family: '小调' },
  { iv: [0, 4, 7, 10, 9], suffix: '13', cn: '属十三和弦', family: '属' },
  { iv: [0, 3, 7, 10, 9], suffix: 'm13', cn: '小十三和弦', family: '小调' },

  // ---- 四音（七和弦 / 六和弦 / add）----
  { iv: [0, 4, 7, 11], suffix: 'maj7', cn: '大七和弦', family: '大调' },
  { iv: [0, 4, 7, 10], suffix: '7', cn: '属七和弦', family: '属' },
  { iv: [0, 3, 7, 10], suffix: 'm7', cn: '小七和弦', family: '小调' },
  { iv: [0, 3, 7, 11], suffix: 'mMaj7', cn: '小大七和弦', family: '小调' },
  { iv: [0, 3, 6, 10], suffix: 'm7♭5', cn: '半减七和弦', family: '半减' },
  { iv: [0, 3, 6, 9], suffix: 'dim7', cn: '减七和弦', family: '减' },
  { iv: [0, 4, 6, 10], suffix: '7♭5', cn: '属七降五和弦', family: '属' },
  { iv: [0, 4, 8, 10], suffix: '7♯5', cn: '属七升五和弦', family: '属' },
  { iv: [0, 4, 8, 11], suffix: 'maj7♯5', cn: '增大大七和弦', family: '增' },
  { iv: [0, 5, 7, 10], suffix: '7sus4', cn: '属七挂四和弦', family: '挂留' },
  { iv: [0, 4, 7, 9], suffix: '6', cn: '大六和弦', family: '大调' },
  { iv: [0, 3, 7, 9], suffix: 'm6', cn: '小六和弦', family: '小调' },
  { iv: [0, 4, 7, 2], suffix: 'add9', cn: '加九和弦', family: '大调' },
  { iv: [0, 3, 7, 2], suffix: 'm(add9)', cn: '小加九和弦', family: '小调' },

  // ---- 三音 ----
  { iv: [0, 4, 7], suffix: '', cn: '大三和弦', family: '大调' },
  { iv: [0, 3, 7], suffix: 'm', cn: '小三和弦', family: '小调' },
  { iv: [0, 3, 6], suffix: 'dim', cn: '减三和弦', family: '减' },
  { iv: [0, 4, 8], suffix: 'aug', cn: '增三和弦', family: '增' },
  { iv: [0, 5, 7], suffix: 'sus4', cn: '挂四和弦', family: '挂留' },
  { iv: [0, 2, 7], suffix: 'sus2', cn: '挂二和弦', family: '挂留' },

  // ---- 二音 ----
  { iv: [0, 7], suffix: '5', cn: '五和弦（强力和弦）', family: '五度' },
].map((t, i) => ({ ...t, rank: i }));

/** 相对根音的音程集合 */
const relSet = (pcs, root) => new Set(pcs.map((p) => (p - root + 12) % 12));

function buildChord({ root, t, useFlat, bassPc, missing = [], extra = [], fuzzy = false }) {
  const chordTonePcs = t.iv.map((i) => (root + i) % 12);
  const bassRel = (bassPc - root + 12) % 12;
  const idx = t.iv.indexOf(bassRel);
  const inverted = idx > 0;
  const nonChordBass = idx === -1;

  const baseName = `${pcName(root, useFlat)}${t.suffix}`;
  const name =
    idx > 0
      ? `${baseName}/${pcName(chordTonePcs[idx], useFlat)}`
      : nonChordBass
        ? `${baseName}/${pcName(bassPc, useFlat)}`
        : baseName;

  const INV_LABEL = ['原位', '第一转位', '第二转位', '第三转位', '第四转位'];

  return {
    key: `${root}-${t.suffix}-${idx}`,
    rootPc: root,
    name,
    baseName,
    suffix: t.suffix,
    cn: t.cn,
    family: t.family,
    chordTonePcs,
    chordToneNames: chordTonePcs.map((p) => pcName(p, useFlat)),
    degrees: t.iv.map((i) => DEGREE[i]),
    intervals: t.iv,
    inversion: idx,
    inversionLabel: nonChordBass ? '非和弦低音' : INV_LABEL[idx] || `${idx} 转位`,
    missingPcs: missing.map((i) => (root + i) % 12),
    extraPcs: extra.map((i) => (root + i) % 12),
    fuzzy,
  };
}

/**
 * 分析一组被按下的 MIDI 音高
 * @param {number[]} midis
 * @param {{useFlat?: boolean}} opts
 */
export function analyze(midis, { useFlat = false } = {}) {
  const notes = [...new Set(midis)].sort((a, b) => a - b);
  if (!notes.length) return { type: 'empty', notes };

  const bass = notes[0];
  const bassPc = pc(bass);
  const pcs = [...new Set(notes.map(pc))].sort((a, b) => a - b);
  const noteLabels = notes.map((m) => midiToLabel(m, useFlat));

  // 单音
  if (pcs.length === 1) {
    return {
      type: 'single',
      notes,
      bass,
      noteLabels,
      name: midiToName(bass, useFlat),
      label: midiToLabel(bass, useFlat),
    };
  }

  // 双音（含八度重叠）
  if (pcs.length === 2) {
    const semi = (pcs[1] - pcs[0] + 12) % 12;
    const low = pcs[0];
    const high = pcs[1];
    const asLow = INTERVAL_CN[semi];
    const asHigh = INTERVAL_CN[(12 - semi) % 12];
    return {
      type: 'dyad',
      notes,
      bass,
      noteLabels,
      name: `${midiToName(low, useFlat)} + ${midiToName(high, useFlat)}`,
      interval: semi,
      intervalLabel: semi <= 6 ? asLow : asHigh,
      inversedLabel: semi <= 6 ? asHigh : asLow,
    };
  }

  // 三音及以上：完全匹配 + 模糊匹配
  const exact = [];
  const fuzzy = [];
  for (let root = 0; root < 12; root++) {
    const rel = relSet(pcs, root);
    for (const t of TEMPLATES) {
      const hit = t.iv.filter((i) => rel.has(i)).length;
      const isExact = hit === t.iv.length && rel.size === t.iv.length;
      if (isExact) {
        exact.push({ root, t });
      } else if (t.iv.length >= 3 && hit >= 3 && hit / t.iv.length >= 0.7) {
        fuzzy.push({
          root,
          t,
          missing: t.iv.filter((i) => !rel.has(i)),
          extra: [...rel].filter((i) => !t.iv.includes(i)),
          hit,
        });
      }
    }
  }

  const score = (c) => {
    const size = c.t.iv.length;
    const rootIsBass = c.root === bassPc ? 1 : 0;
    const bassInChord = c.t.iv.includes((bassPc - c.root + 12) % 12) ? 1 : 0;
    return size * 1000 + rootIsBass * 50 + bassInChord * 10 - c.t.rank;
  };

  exact.sort((a, b) => score(b) - score(a));
  fuzzy.sort((a, b) => {
    const sa = a.hit * 10 - a.missing.length * 4 - a.extra.length * 4 - a.t.rank * 0.1;
    const sb = b.hit * 10 - b.missing.length * 4 - b.extra.length * 4 - b.t.rank * 0.1;
    if (Math.abs(sa - sb) > 1e-6) return sb - sa;
    return (b.root === bassPc ? 1 : 0) - (a.root === bassPc ? 1 : 0);
  });

  if (!exact.length && !fuzzy.length) {
    return { type: 'unknown', notes, bass, noteLabels, pcs, pcsNames: pcs.map((p) => pcName(p, useFlat)) };
  }

  const pool = exact.length ? exact : fuzzy;
  const isFuzzy = !exact.length;
  const primary = buildChord({
    ...pool[0],
    useFlat,
    bassPc,
    missing: pool[0].missing || [],
    extra: pool[0].extra || [],
    fuzzy: isFuzzy,
  });

  const seen = new Set([primary.name]);
  const alternatives = [];
  for (const c of pool.slice(1)) {
    const chord = buildChord({
      ...c,
      useFlat,
      bassPc,
      missing: c.missing || [],
      extra: c.extra || [],
      fuzzy: isFuzzy,
    });
    if (seen.has(chord.name)) continue;
    seen.add(chord.name);
    alternatives.push(chord);
    if (alternatives.length >= 5) break;
  }

  return {
    type: 'chord',
    notes,
    bass,
    noteLabels,
    pcs,
    pcsNames: pcs.map((p) => pcName(p, useFlat)),
    primary,
    alternatives,
    fuzzy: isFuzzy,
  };
}

export { TEMPLATES, INTERVAL_CN };
