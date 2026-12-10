import { describe, expect, it } from 'vitest';
import { audioToTranscription, detectNotes, DetectedNote, estimateTempo, guessKey, quantizeNotes } from './audioTranscribe';
import { aiToTab } from './ai';
import { parseTab } from './tabText';

const SR = 22050;

/** "Bản thu" giả lập như audioAlign.test: tiếng có hoạ âm, rung nhẹ, nhịp co giãn, ngắt hơi giữa các nốt */
function sing(notes: [number, number][], bpm: number, seed = 1, jitter = 0.06) {
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const spb = 60 / bpm;
  const total = notes.reduce((t, [, b]) => t + b * spb * 1.1, 0.5) + 1;
  const out = new Float32Array(Math.ceil(total * SR));
  let t = 0.4;
  for (const [midi, beats] of notes) {
    const len = beats * spb * (1 - jitter + 2 * jitter * rand());
    if (midi > 0) {
      const f0 = 440 * 2 ** ((midi - 69) / 12);
      const n0 = Math.floor(t * SR), n1 = Math.floor((t + len * 0.88) * SR);
      let ph = 0;
      for (let i = n0; i < n1 && i < out.length; i++) {
        const tt = (i - n0) / SR, rel = (n1 - i) / SR;
        const env = Math.min(1, tt / 0.03) * Math.min(1, rel / 0.05);
        ph += (2 * Math.PI * f0 * (1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * tt))) / SR;
        out[i] += 0.3 * env * (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph));
      }
    }
    t += len;
  }
  for (let i = 0; i < out.length; i++) out[i] += (rand() - 0.5) * 0.004;
  return out;
}

// "Ode to Joy" có nốt đen chấm + móc đơn, giọng Đô trưởng, 4/4 không lấy đà
const ODE: [number, number][] = [
  [64, 1], [64, 1], [65, 1], [67, 1], [67, 1], [65, 1], [64, 1], [62, 1],
  [60, 1], [60, 1], [62, 1], [64, 1], [64, 1.5], [62, 0.5], [62, 2],
  [64, 1], [64, 1], [65, 1], [67, 1], [67, 1], [65, 1], [64, 1], [62, 1],
  [60, 1], [60, 1], [62, 1], [64, 1], [62, 1.5], [60, 0.5], [60, 2],
];

// "Happy Birthday" 3/4, lấy đà 1 phách (hai móc đơn), giọng Fa trưởng
const BIRTHDAY: [number, number][] = [
  [60, 0.5], [60, 0.5], [62, 1], [60, 1], [65, 1], [64, 2],
  [60, 0.5], [60, 0.5], [62, 1], [60, 1], [67, 1], [65, 2],
  [60, 0.5], [60, 0.5], [72, 1], [69, 1], [65, 1], [64, 1], [62, 1],
  [70, 0.5], [70, 0.5], [69, 1], [65, 1], [67, 1], [65, 2],
];

/** so chuỗi nốt dò được với giai điệu đúng (cùng độ dài thì so từng nốt) */
function score(got: { midi: number | null; beats: number }[], want: [number, number][]) {
  const notes = got.filter((n) => n.midi !== null) as { midi: number; beats: number }[];
  let pitch = 0, dur = 0;
  const m = Math.min(notes.length, want.length);
  for (let i = 0; i < m; i++) {
    if (notes[i].midi === want[i][0]) pitch++;
    if (Math.abs(notes[i].beats - want[i][1]) < 1e-6) dur++;
  }
  return { count: notes.length, pitch: pitch / want.length, dur: dur / want.length };
}

describe('bản thu → tab', () => {
  it('dò đủ nốt, đúng cao độ (Ode to Joy, 96 bpm)', () => {
    const notes = detectNotes(sing(ODE, 96), SR, 'solo');
    expect(notes.length).toBe(ODE.length);
    expect(notes.map((n) => n.midi)).toEqual(ODE.map(([m]) => m));
  });

  it('đoán tempo gần đúng và làm tròn trường độ', () => {
    for (const [mel, bpm, barBeats] of [[ODE, 96, 4], [ODE, 72, 4], [BIRTHDAY, 110, 3]] as const) {
      const notes = detectNotes(sing(mel as [number, number][], bpm, 3), SR, 'solo');
      const t = estimateTempo(notes);
      expect(Math.abs(t.bpm - bpm) / bpm, `tempo ${bpm} → ${t.bpm}`).toBeLessThan(0.06);
      const q = quantizeNotes(notes, { bpm: t.bpm, offset: t.offset, barBeats, grid: 0.5 });
      const s = score(q.notes, mel as [number, number][]);
      expect(s.pitch, `cao độ ${bpm}`).toBeGreaterThanOrEqual(0.95);
      expect(s.dur, `trường độ ${bpm}: ${q.notes.map((n) => n.beats).join(' ')}`).toBeGreaterThanOrEqual(0.85);
    }
  });

  it('nhận ra nhịp lấy đà (Happy Birthday 3/4)', () => {
    const notes = detectNotes(sing(BIRTHDAY, 100, 5, 0.03), SR, 'solo');
    const t = estimateTempo(notes);
    const q = quantizeNotes(notes, { bpm: t.bpm, offset: t.offset, barBeats: 3, grid: 0.5 });
    expect(q.pickupBeats).toBe(1);
  });

  it('đoán giọng', () => {
    const mel = (m: [number, number][]) => m.map(([midi, beats], i) => ({ start: i, beats, midi }));
    expect(guessKey(mel(ODE))).toBe('C');
    expect(guessKey(mel(BIRTHDAY))).toBe('F');
  });

  it('làm tròn: nối chỗ ngắt hơi ngắn, nốt sát nhau không chồng lên nhau', () => {
    const n = (start: number, end: number, midi: number): DetectedNote => ({ start, end, midi });
    // 60 bpm, phách = 1 giây
    const q = quantizeNotes([n(0, 0.8, 60), n(1.02, 1.4, 62), n(1.48, 2.9, 64), n(4.05, 5, 65)], { bpm: 60, offset: 0, barBeats: 4, grid: 0.5 });
    expect(q.notes.map((x) => [x.start, x.beats])).toEqual([[0, 1], [1, 0.5], [1.5, 1.5], [4, 1]]);
  });

  it('ra tab cho kèn chromatic và diatonic', () => {
    const notes = detectNotes(sing(ODE, 90, 7), SR, 'solo');
    const t = estimateTempo(notes);
    const tr = audioToTranscription(notes, { ...t, barBeats: 4, grid: 0.5, title: 'Thử', timeSig: '4/4' });
    expect(tr.songKey).toBe('C');
    for (const type of ['diatonic', 'chromatic'] as const) {
      const c = aiToTab(tr, 'auto', true, type);
      expect(parseTab(c.body, c.harpKey, c.harpType).issues.filter((i) => i.level === 'error')).toEqual([]);
      expect(c.fit.stats.unplayable).toBe(0);
    }
  });
});

/**
 * Tiếng huýt sáo giả lập: gần như sin thuần (hoạ âm 2 rất nhỏ), cao hơn giai điệu `up` nửa cung, có hơi gió (ồn
 * trắng nhỏ), cao độ trôi nhẹ. Trộn thêm tạp âm: tiếng người nói (150 Hz nhiều hoạ âm), máy chạy (ồn nâu to),
 * và vài tiếng "cạch" ngắn (chén đũa) rơi vào giữa nốt và chỗ nghỉ.
 */
function whistle(notes: [number, number][], bpm: number, sr: number, seed = 1, up = 24, noisy = true) {
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const spb = 60 / bpm;
  const total = notes.reduce((t, [, b]) => t + b * spb * 1.1, 0.5) + 1;
  const out = new Float32Array(Math.ceil(total * sr));
  let t = 0.4;
  for (const [midi, beats] of notes) {
    const len = beats * spb * (0.95 + 0.1 * rand());
    const f0 = 440 * 2 ** ((midi + up - 69) / 12) * (1 + 0.006 * (rand() - 0.5));
    const n0 = Math.floor(t * sr), n1 = Math.floor((t + len * 0.85) * sr);
    let ph = 0;
    for (let i = n0; i < n1 && i < out.length; i++) {
      const tt = (i - n0) / sr, rel = (n1 - i) / sr;
      const env = Math.min(1, tt / 0.02) * Math.min(1, rel / 0.03);
      ph += (2 * Math.PI * f0 * (1 + 0.003 * Math.sin(2 * Math.PI * 4 * tt))) / sr;
      out[i] += 0.25 * env * (Math.sin(ph) + 0.03 * Math.sin(2 * ph) + 0.04 * (rand() - 0.5));
    }
    t += len;
  }
  if (noisy) {
    let brown = 0, vph = 0;
    for (let i = 0; i < out.length; i++) {
      const tt = i / sr;
      brown = 0.995 * brown + (rand() - 0.5) * 0.02;
      // "người nói" bật tắt theo âm tiết, cao độ lên xuống quanh 150 Hz
      const f = 150 * (1 + 0.15 * Math.sin(2 * Math.PI * 0.7 * tt));
      vph += (2 * Math.PI * f) / sr;
      const syll = Math.max(0, Math.sin(2 * Math.PI * 3.1 * tt));
      let voice = 0;
      for (let h = 1; h <= 8; h++) voice += Math.sin(h * vph) / h;
      out[i] += brown * 0.6 + 0.06 * syll * voice + (rand() - 0.5) * 0.01;
    }
    for (let k = 0; k < Math.floor(total * 1.5); k++) {
      const n0 = Math.floor(rand() * (out.length - sr * 0.03)), fc = 3000 + 4000 * rand();
      for (let i = 0; i < sr * 0.012; i++) out[n0 + i] += 0.3 * Math.exp(-i / (sr * 0.003)) * Math.sin((2 * Math.PI * fc * i) / sr) * (0.5 + rand());
    }
  }
  return out;
}

/**
 * Huýt sáo "người thật": hơi thổi không đều (âm lượng lên xuống chậm, có lúc tụt hẳn 30–60 ms), tiếng tắt
 * thoáng qua chỉ còn tiếng gió (20–50 ms, 1–2 lần mỗi giây), vào nốt hơi thấp rồi trượt lên, cao độ trôi ±25 cent.
 * Các nốt cùng cao độ liền nhau vẫn ngắt hơi rõ (≥ 60 ms gần như lặng) như khi huýt thật.
 */
function realWhistle(notes: [number, number][], bpm: number, sr: number, seed = 1, up = 24) {
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const spb = 60 / bpm;
  const total = notes.reduce((t, [, b]) => t + b * spb * 1.1, 0.5) + 1;
  const out = new Float32Array(Math.ceil(total * sr));
  let t = 0.4;
  for (const [midi, beats] of notes) {
    const len = beats * spb * (0.95 + 0.1 * rand());
    const f0 = 440 * 2 ** ((midi + up - 69) / 12);
    const gap = Math.max(0.06, len * 0.12);
    const n0 = Math.floor(t * sr), n1 = Math.floor((t + len - gap) * sr);
    let ph = 0, amp = 0.8, drift = 0, breakLeft = 0, dipLeft = 0;
    for (let i = n0; i < n1 && i < out.length; i++) {
      const tt = (i - n0) / sr, rel = (n1 - i) / sr;
      if (i % 64 === 0) {
        amp = Math.min(1, Math.max(0.35, amp + (rand() - 0.5) * 0.08));
        drift = Math.max(-0.25, Math.min(0.25, drift + (rand() - 0.5) * 0.03));
        if (breakLeft <= 0 && dipLeft <= 0 && tt > 0.06 && rel > 0.06) {
          const r = rand();
          if (r < 1.5 * 64 / sr) breakLeft = Math.floor((0.02 + 0.03 * rand()) * sr);
          else if (r < 3 * 64 / sr) dipLeft = Math.floor((0.03 + 0.03 * rand()) * sr);
        }
      }
      const scoop = tt < 0.05 ? -1.2 * (1 - tt / 0.05) : 0;
      const semis = scoop + drift + 0.15 * Math.sin(2 * Math.PI * 5 * tt);
      ph += (2 * Math.PI * f0 * 2 ** (semis / 12)) / sr;
      const env = Math.min(1, tt / 0.03) * Math.min(1, rel / 0.03);
      let tone = amp;
      if (breakLeft > 0) { tone = 0.03; breakLeft--; }
      else if (dipLeft > 0) { tone *= 0.3; dipLeft--; }
      out[i] += 0.25 * env * (tone * Math.sin(ph) + 0.12 * (rand() - 0.5));
    }
    t += len;
  }
  for (let i = 0; i < out.length; i++) out[i] += (rand() - 0.5) * 0.006;
  return out;
}

describe('bản thu huýt sáo → tab', () => {
  it('dò đủ nốt, đúng cao độ, hạ về đúng quãng tám (Ode to Joy huýt cao hai quãng tám, có tạp âm)', () => {
    for (const sr of [22050, 44100, 48000]) {
      const notes = detectNotes(whistle(ODE, 96, sr), sr, 'whistle');
      expect(notes.map((n) => n.midi), `sr ${sr}`).toEqual(ODE.map(([m]) => m));
    }
  });

  it('huýt cao một quãng tám, giai điệu nhảy quãng rộng (Happy Birthday)', () => {
    const notes = detectNotes(whistle(BIRTHDAY, 110, 44100, 4, 12), 44100, 'whistle');
    expect(notes.map((n) => n.midi)).toEqual(BIRTHDAY.map(([m]) => m));
    const t = estimateTempo(notes);
    expect(Math.abs(t.bpm - 110) / 110).toBeLessThan(0.06);
  });

  it('cùng bản thu có tạp âm: chế độ huýt sáo đúng hết, chế độ hát / thổi lẫn nốt rác', () => {
    const rec = whistle(ODE, 96, 44100, 2);
    const w = detectNotes(rec, 44100, 'whistle');
    expect(w.map((n) => n.midi)).toEqual(ODE.map(([m]) => m));
    const solo = detectNotes(rec, 44100, 'solo');
    // dò theo tầm giọng hát: nhảy quãng tám lung tung, thừa nhiều nốt
    expect(solo.length).toBeGreaterThan(ODE.length * 1.3);
  });

  it('chỉ có tạp âm (nói chuyện, máy chạy, tiếng cạch) → không ra nốt nào', () => {
    const sr = 44100;
    const noise = whistle([[60, 16]], 60, sr, 9, 24, true);
    // xoá phần huýt sáo: tạo lại không có nốt bằng cách trừ bản sạch
    const clean = whistle([[60, 16]], 60, sr, 9, 24, false);
    for (let i = 0; i < noise.length; i++) noise[i] -= clean[i];
    expect(detectNotes(noise, sr, 'whistle')).toEqual([]);
  });

  it('hơi huýt chập chờn (tắt thoáng qua, lúc to lúc nhỏ) không làm một nốt vỡ thành nhiều mẩu', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const notes = detectNotes(realWhistle(ODE, 96, 44100, seed), 44100, 'whistle');
      expect(notes.map((n) => n.midi), `seed ${seed}`).toEqual(ODE.map(([m]) => m));
    }
    const b = detectNotes(realWhistle(BIRTHDAY, 110, 48000, 6, 12), 48000, 'whistle');
    expect(b.map((n) => n.midi)).toEqual(BIRTHDAY.map(([m]) => m));
  });

  it('nốt lặp nhanh có ngắt hơi thật vẫn tách đủ (8 móc đơn cùng cao độ, 120 bpm)', () => {
    const mel: [number, number][] = [[64, 0.5], [64, 0.5], [64, 0.5], [64, 0.5], [67, 0.5], [67, 0.5], [67, 0.5], [67, 0.5], [65, 2]];
    for (const seed of [1, 2, 3]) {
      const notes = detectNotes(realWhistle(mel, 120, 44100, seed), 44100, 'whistle');
      expect(notes.map((n) => n.midi), `seed ${seed}`).toEqual(mel.map(([m]) => m));
    }
  });

  it('ra tab chơi được', () => {
    const notes = detectNotes(whistle(ODE, 90, 44100, 7), 44100, 'whistle');
    const t = estimateTempo(notes);
    const tr = audioToTranscription(notes, { ...t, barBeats: 4, grid: 0.5, title: 'Thử', timeSig: '4/4' });
    expect(tr.songKey).toBe('C');
    const c = aiToTab(tr, 'auto', true, 'diatonic');
    expect(c.fit.stats.unplayable).toBe(0);
  });
});
