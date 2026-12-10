/**
 * Dò cao độ tiếng HUÝT SÁO (bản thu → tab, chế độ "Huýt sáo").
 *
 * Tiếng huýt sáo gần như một sóng sin thuần, nằm ở vùng ~500–4000 Hz, cao hơn hẳn phần lớn tạp âm thường gặp
 * (quạt, xe, máy lạnh, tiếng người nói ~100–300 Hz). Nên ở đây:
 *  1. lọc bỏ tần số thấp (lọc thông cao bậc 4, cắt ~450 Hz) trước khi dò → tiếng ồn nền và giọng nói gần như mất hẳn
 *  2. chỉ tìm cao độ trong tầm 450–4200 Hz (tầm giọng hát / kèn của trackPitch là 70–1200 Hz → huýt sáo lọt ra ngoài)
 *  3. đòi âm thật "sạch" (YIN clarity ≥ 0.8, chế độ hát là 0.6): tiếng lạ không đủ trong thì bỏ qua, không thành nốt
 *  4. tách nốt theo kiểu huýt sáo (segmentWhistle): hơi huýt không đều — tiếng tắt thoáng qua chỉ còn tiếng gió,
 *     âm lượng chập chờn — không được cắt một nốt thành nhiều mẩu (lỗi "cà lăm"); chỉ chỗ ngắt hơi thật (gần như
 *     lặng hẳn) mới tách hai nốt cùng cao độ
 * Huýt sáo thường cao hơn nốt định chơi một quãng tám trở lên → whistleOctaveShift hạ cả bài về tầm giữa.
 * Không phụ thuộc DOM (test được trong Node).
 */
import { yin } from '../audio/pitch';
import { hzToMidiFloat } from './harp';
import { AudioNote, HOP_SEC, PitchFrame, segmentNotes } from './audioAlign';

export const WHISTLE_MIN_HZ = 450;
export const WHISTLE_MAX_HZ = 4200;
const MIN_CLARITY = 0.8;

/** Lọc thông cao Butterworth bậc 2 (công thức RBJ), áp dụng tại chỗ */
function highpass(x: Float32Array, sr: number, fc: number): void {
  const w = (2 * Math.PI * fc) / sr, cos = Math.cos(w), alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0, b1 = -(1 + cos) / a0, b2 = b0;
  const a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    x[i] = y0;
  }
}

/** Cao độ tiếng huýt sáo theo thời gian (mỗi 10 ms); khung lặng / tạp âm → midi null */
export function trackWhistle(samples: Float32Array, sampleRate: number): PitchFrame[] {
  // hạ mẫu còn ~22–24 kHz (đủ cho 4 kHz, YIN nhanh gấp đôi); giữ nguyên nếu bản thu đã ≤ 24 kHz
  const f = sampleRate > 30000 ? 2 : 1;
  const sr = sampleRate / f;
  const y = new Float32Array(Math.floor(samples.length / f));
  for (let i = 0; i < y.length; i++) {
    let s = 0;
    for (let k = 0; k < f; k++) s += samples[i * f + k];
    y[i] = s / f;
  }
  highpass(y, sr, WHISTLE_MIN_HZ);
  highpass(y, sr, WHISTLE_MIN_HZ);

  // cửa sổ ~25 ms: đủ dài cho nốt thấp nhất (≥ 5 chu kỳ ở 450 Hz trong nửa cửa sổ YIN dùng để so)
  const win = 2 * Math.round(sr * 0.0125), hop = Math.max(1, Math.round(sr * HOP_SEC));
  const buf = new Float32Array(win);
  const raw: { t: number; hz: number | null; clarity: number; rms: number }[] = [];
  for (let p = 0; p + win <= y.length; p += hop) {
    let e = 0;
    for (let i = 0; i < win; i++) { buf[i] = y[p + i]; e += buf[i] * buf[i]; }
    const rms = Math.sqrt(e / win);
    const r = rms > 1e-4 ? yin(buf, sr, WHISTLE_MIN_HZ, WHISTLE_MAX_HZ, 0.1) : null;
    raw.push({ t: (p + win / 2) / sr, hz: r?.hz ?? null, clarity: r?.clarity ?? 0, rms });
  }
  if (!raw.length) return [];
  // ngưỡng lặng theo chính bản thu (sau lọc): nền ồn và mức to nhất — như trackPitch
  const sorted = raw.map((r) => r.rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)], peak = sorted[Math.floor(sorted.length * 0.98)];
  const gate = Math.max(floor < peak * 0.25 ? floor * 2.5 : 0, peak * 0.08, 1e-4);
  const frames: PitchFrame[] = raw.map((r) => ({
    t: r.t, rms: r.rms,
    midi: r.hz && r.rms >= gate && r.clarity >= MIN_CLARITY && r.hz >= WHISTLE_MIN_HZ && r.hz <= WHISTLE_MAX_HZ ? hzToMidiFloat(r.hz) : null,
  }));
  // khung lẻ loi (tiếng chim / chén đũa chạm nhau thoáng qua): cao độ lệch hẳn cả hai bên → bỏ
  for (let i = 0; i < frames.length; i++) {
    const m = frames[i].midi;
    if (m === null) continue;
    const near = frames.slice(Math.max(0, i - 3), i + 4).filter((g) => g !== frames[i] && g.midi !== null && Math.abs(g.midi - m) < 1.5).length;
    if (near < 2) frames[i].midi = null;
  }
  return frames;
}

/**
 * Tách nốt từ khung cao độ huýt sáo. Khác segmentNotes (hát / thổi kèn) ở hai chỗ:
 *  - khoảng mất tiếng ngắn (≤ 120 ms) giữa hai khung cùng cao độ mà vẫn còn tiếng gió (≥ 4 lần nền lặng của
 *    bản thu) là hơi huýt chập chờn → nối liền; ngắt hơi thật thì gần như lặng hẳn → vẫn tách
 *  - âm lượng tụt rồi lên lại chỉ tính là huýt lại nốt mới khi tụt gần như lặng (< 8% đỉnh), không phải 45% như khi
 *    hát: hơi huýt chập chờn hay tụt tới 15–30% rồi lên lại, còn huýt lại nốt mới thì gần như luôn ngắt hơi
 */
export function segmentWhistle(frames: PitchFrame[]): AudioNote[] {
  if (!frames.length) return [];
  const rms = frames.map((f) => f.rms).sort((a, b) => a - b);
  // (bản thu có đoạn lặng tuyệt đối ở đầu / cuối thì nền = 0 → chặn dưới để chỗ ngắt hơi thật không bị nối)
  const floor = Math.max(rms[Math.floor(rms.length * 0.1)], rms[rms.length - 1] * 0.005, 1e-4);
  const fr = frames.map((f) => ({ ...f }));
  for (let i = 0; i < fr.length; i++) {
    if (fr[i].midi !== null || i === 0 || fr[i - 1].midi === null) continue;
    let j = i;
    while (j < fr.length && fr[j].midi === null) j++;
    if (j >= fr.length) break;
    const a = fr[i - 1], b = fr[j], len = j - i;
    const minRms = Math.min(...fr.slice(i, j).map((f) => f.rms));
    if (Math.abs(a.midi! - b.midi!) < 0.7 && (len <= 3 || (len <= 12 && minRms >= floor * 4))) {
      // lấp chỗ hổng: giữ cao độ và âm lượng của khung trước để không bị tính là ngắt hơi / huýt lại
      for (let k = i; k < j; k++) fr[k] = { t: fr[k].t, midi: a.midi! + ((b.midi! - a.midi!) * (k - i + 1)) / (len + 1), rms: Math.max(fr[k].rms, Math.min(a.rms, b.rms)) };
    }
    i = j;
  }
  return segmentNotes(fr, { dip: 0.08, rise: 4 });
}

/** Số nửa cung (bội của 12, ≤ 0) để đưa trung vị cao độ bài huýt sáo về gần A4 (MIDI 69) */
export function whistleOctaveShift(midis: number[]): number {
  if (!midis.length) return 0;
  const s = [...midis].sort((a, b) => a - b), med = s[s.length >> 1];
  let best = 0;
  for (const k of [1, 2]) if (Math.abs(med - 12 * k - 69) < Math.abs(med - best - 69)) best = 12 * k;
  return -best;
}
