/**
 * Chế độ "Theo dõi": nghe micro, đoán người chơi đang ở nốt nào trong bài để trang tự cuộn theo.
 * Khác "Chờ nốt" (đứng chờ thổi đúng mới đi tiếp), ở đây người chơi chơi tự do: thổi sai không sao,
 * bỏ nốt thì nhảy tới, chơi lại vài nốt thì lùi, sang đoạn khác thì tự tìm lại chỗ.
 */

/** một lần đọc micro (đủ các trường của PitchReading cần dùng) */
export interface FollowReading {
  nearest: number;
  cents: number;
  rms: number;
}

/** số khung liền nhau giữ cùng cao độ mới tính là một nốt (tiếng lướt qua không bị bắt) */
export const NOTE_FRAMES = 4;
/** số khung lặng / không rõ tiếng thì coi như nốt đã dứt */
export const GAP_FRAMES = 3;
/** lệch quá mức này (cent) coi như không rõ nốt */
const MAX_CENTS = 50;

/**
 * Tách tiếng micro thành từng nốt: trả về midi mỗi khi một nốt mới vang lên.
 * Cùng một nốt lặp lại (vd. 4 4 4) được tính là nốt mới khi có khoảng lặng ở giữa,
 * hoặc tiếng nhỏ dần rồi bỗng to lại (đàn gảy: guitar, kalimba… không có khoảng lặng).
 */
export class NoteSegmenter {
  private current: number | null = null;
  private cand: number | null = null;
  private candN = 0;
  private gap = 0;
  /** đường âm lượng từ lúc nốt đang vang bắt đầu: đỉnh và đáy sau đỉnh */
  private peak = 0;
  private trough = Infinity;
  private age = 0;

  feed(r: FollowReading | null): number | null {
    if (!r || Math.abs(r.cents) > MAX_CENTS) {
      this.cand = null;
      this.candN = 0;
      if (++this.gap >= GAP_FRAMES) this.current = null;
      return null;
    }
    this.gap = 0;
    if (r.nearest === this.current) {
      this.cand = null;
      this.candN = 0;
      this.age++;
      if (r.rms > this.peak && this.trough === Infinity) { this.peak = r.rms; return null; }
      if (r.rms < this.trough) { this.trough = r.rms; return null; }
      // tiếng đã nhỏ còn nửa rồi bật to gấp đôi: gảy / thổi lại cùng nốt
      if (this.age > NOTE_FRAMES && this.trough < this.peak * 0.5 && r.rms > this.trough * 2) {
        this.onset(r.rms);
        return this.current;
      }
      return null;
    }
    if (r.nearest === this.cand) this.candN++;
    else { this.cand = r.nearest; this.candN = 1; }
    if (this.candN < NOTE_FRAMES) return null;
    this.current = this.cand;
    this.cand = null;
    this.candN = 0;
    this.onset(r.rms);
    return this.current;
  }

  private onset(rms: number) {
    this.peak = rms;
    this.trough = Infinity;
    this.age = 0;
  }
}

/** nhìn trước tối đa bao nhiêu nốt (người chơi bỏ nốt) */
export const LOOK_AHEAD = 6;
/** lùi lại tối đa bao nhiêu nốt (người chơi chơi lại); xa hơn là nhảy đoạn */
export const LOOK_BACK = 4;
/** số nốt liền không giải thích được thì báo đang lạc chỗ */
export const LOST_AFTER = 3;

/*
 * Chi phí (càng thấp càng hợp lý) của từng cách giải thích một nốt vừa nghe.
 * Micro nghe nhạc cụ thật hay bắt nhầm (bồi âm, tiếng lướt giữa hai nốt, tiếng vang, hơi thở),
 * nên một nốt lạ không được kéo cả trang đi: nhảy xa hay lùi lại phải có thêm nốt sau xác nhận.
 */
/** nốt lạ (thổi sai / tiếng nhiễu): đứng yên */
const INS = 2;
/** đi tới nốt kế nhưng cao độ sai */
const MIS = 2.5;
/** lệch quãng tám (dò cao độ hay nhầm quãng tám) */
const OCT = 1.7;
/** nghe lại đúng nốt đang chơi (tiếng vang, gảy / thổi lại): đứng yên */
const REPEAT = 0.5;
/** mỗi nốt bỏ qua: bỏ 1 nốt thì nhảy ngay, bỏ từ 2 nốt phải chờ nốt sau xác nhận */
const SKIP = 1.4;
/** lùi lại: luôn chờ nốt sau xác nhận */
const BACK = 2.5;
const BACK_EACH = 0.3;
/** nhảy xa (sang đoạn khác, chơi lại từ đầu): cần khoảng 4 nốt liền khớp chỗ mới */
const JUMP = 6.5;
/** chơi hết bài rồi chơi lại từ đầu: nốt cuối nối với nốt đầu */
const WRAP = 0.5;
/** chặn trên: chỗ đã quá xa vời thì như nhau */
const CAP = 12;

/** chi phí khi nghe `heard` ở chỗ nốt `want` */
function emit(heard: number, want: number): number {
  if (heard === want) return 0;
  return (heard - want) % 12 === 0 ? OCT : MIS;
}

/**
 * Bám vị trí trong bài: giữ chi phí cho mọi chỗ có thể đang chơi (trạng thái s = nốt thứ s-1, s = 0 là chưa chơi),
 * mỗi nốt nghe được cập nhật theo các bước đi tới / bỏ nốt / đứng yên / lùi / nhảy xa, rồi chọn chỗ rẻ nhất.
 */
export class SongFollower {
  private cost: Float64Array;
  private s: number;
  private misses = 0;
  private seg = new NoteSegmenter();

  /** `seq`: midi các nốt trong bài theo thứ tự; `start`: vị trí nốt vừa chơi (-1 = chưa chơi nốt nào) */
  constructor(private readonly seq: number[], start = -1) {
    this.cost = new Float64Array(seq.length + 1);
    this.s = 0;
    this.reset(start);
  }

  /** vị trí nốt đang chơi trong `seq` (-1 = chưa bắt đầu) */
  get pos() { return this.s - 1; }
  /** đang lạc chỗ: mấy nốt liền không khớp chỗ nào */
  get lost() { return this.misses >= LOST_AFTER; }

  /** chạm vào một nốt: theo dõi lại từ đó (`pos` = nốt ngay trước nốt sẽ chơi) */
  reset(pos: number) {
    this.s = Math.min(Math.max(-1, pos), this.seq.length - 1) + 1;
    this.cost.fill(CAP);
    this.cost[this.s] = 0;
    this.misses = 0;
  }

  /** một lần đọc micro */
  feed(r: FollowReading | null) {
    const m = this.seg.feed(r);
    if (m !== null) this.note(m);
  }

  /** một nốt vừa vang lên (đã tách xong) */
  note(m: number) {
    const { seq } = this;
    const n = seq.length;
    const prev = this.cost;
    const next = new Float64Array(n + 1);
    for (let q = 0; q <= n; q++) {
      // đứng yên: nghe lại nốt đang chơi, hoặc nốt lạ
      let c = prev[q] + (q > 0 ? Math.min(INS, REPEAT + emit(m, seq[q - 1])) : INS);
      if (q > 0) {
        const e = emit(m, seq[q - 1]);
        // đi tới nốt q (bỏ d nốt ở giữa)
        for (let d = 0; d < LOOK_AHEAD && q - 1 - d >= 0; d++) c = Math.min(c, prev[q - 1 - d] + d * SKIP + e);
        // lùi lại chơi lại nốt q
        for (let p = q + 1; p <= Math.min(n, q + LOOK_BACK); p++) c = Math.min(c, prev[p] + BACK + BACK_EACH * (p - q - 1) + e);
        // hết bài, chơi lại từ đầu (bỏ d nốt đầu)
        if (q <= LOOK_AHEAD && n > LOOK_AHEAD) c = Math.min(c, prev[n] + WRAP + (q - 1) * SKIP + e);
        // nhảy xa (chi phí thấp nhất trước đó luôn là 0)
        c = Math.min(c, JUMP + e);
      }
      next[q] = c;
    }
    let min = Infinity;
    for (let q = 0; q <= n; q++) min = Math.min(min, next[q]);
    // nốt này không khớp chỗ nào (chỉ giải thích được là nốt lạ) thì tính là một lần trượt
    this.misses = min >= INS ? this.misses + 1 : 0;
    // chọn chỗ rẻ nhất; ngang nhau thì giữ chỗ cũ, rồi tới chỗ gần nhất
    let best = this.s;
    for (let q = 0; q <= n; q++) {
      next[q] = Math.min(CAP, next[q] - min);
      if (next[q] < next[best] - 1e-9 || (Math.abs(next[q] - next[best]) <= 1e-9 && Math.abs(q - this.s) < Math.abs(best - this.s))) best = q;
    }
    this.cost = next;
    this.s = best;
  }
}
