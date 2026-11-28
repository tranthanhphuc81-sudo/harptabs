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
/** lùi lại tối đa bao nhiêu nốt (người chơi chơi lại) */
export const LOOK_BACK = 3;
/** số nốt không khớp liên tiếp thì coi như lạc chỗ, dò lại cả bài */
export const LOST_AFTER = 3;
/** số nốt nghe gần nhất dùng để dò lại chỗ đang chơi */
const HISTORY = 5;

/** 2 = đúng nốt, 1 = đúng tên nốt nhưng khác quãng tám (dò cao độ hay nhầm quãng tám), 0 = khác */
function match(heard: number, want: number): number {
  if (heard === want) return 2;
  return (heard - want) % 12 === 0 ? 1 : 0;
}

export class SongFollower {
  private _pos: number;
  private _lost = false;
  private misses = 0;
  private history: number[] = [];
  private seg = new NoteSegmenter();

  /** `seq`: midi các nốt trong bài theo thứ tự; `start`: vị trí nốt vừa chơi (-1 = chưa chơi nốt nào) */
  constructor(private readonly seq: number[], start = -1) {
    this._pos = Math.min(Math.max(-1, start), seq.length - 1);
  }

  /** vị trí nốt đang chơi trong `seq` (-1 = chưa bắt đầu) */
  get pos() { return this._pos; }
  /** đang lạc chỗ: chờ thêm vài nốt để dò lại */
  get lost() { return this._lost; }

  /** chạm vào một nốt: theo dõi lại từ đó (`pos` = nốt ngay trước nốt sẽ chơi) */
  reset(pos: number) {
    this._pos = Math.min(Math.max(-1, pos), this.seq.length - 1);
    this._lost = false;
    this.misses = 0;
    this.history = [];
  }

  /** một lần đọc micro */
  feed(r: FollowReading | null) {
    const m = this.seg.feed(r);
    if (m !== null) this.note(m);
  }

  /** một nốt vừa vang lên (đã tách xong) */
  note(m: number) {
    this.history.push(m);
    if (this.history.length > HISTORY) this.history.shift();
    if (!this._lost) {
      const j = this.near(m);
      if (j !== null) { this.found(j); return; }
      if (++this.misses < LOST_AFTER) return;
      this._lost = true;
    }
    const j = this.resync();
    if (j !== null) this.found(j);
  }

  private found(j: number) {
    this._pos = j;
    this._lost = false;
    this.misses = 0;
  }

  /** tìm nốt khớp quanh chỗ đang chơi: tới trước (bỏ nốt thì nhảy), không có thì lùi lại (chơi lại) */
  private near(m: number): number | null {
    let best: number | null = null;
    let bestCost = Infinity;
    const end = Math.min(this.seq.length - 1, this._pos + LOOK_AHEAD);
    for (let j = this._pos + 1; j <= end; j++) {
      const s = match(m, this.seq[j]);
      if (!s) continue;
      // mỗi nốt bỏ qua tốn 1, lệch quãng tám tốn 2: nốt kế lệch quãng tám vẫn hơn nhảy xa 3 nốt
      const cost = j - this._pos - 1 + (s === 2 ? 0 : 2);
      if (cost < bestCost) { best = j; bestCost = cost; }
    }
    if (best !== null) return best;
    for (let j = this._pos; j >= Math.max(0, this._pos - LOOK_BACK); j--) {
      if (this.seq[j] === m) return j;
    }
    return null;
  }

  /**
   * dò cả bài tìm đoạn khớp với mấy nốt vừa nghe; chọn đoạn gần chỗ cũ nhất.
   * Thử 5 nốt gần nhất (cho sai 1), không được thì bớt dần các nốt cũ (có thể là nốt sai trước lúc lạc), ít nhất 3 nốt khớp hết.
   */
  private resync(): number | null {
    for (let k = Math.min(HISTORY, this.history.length); k >= 3; k--) {
      const j = this.find(this.history.slice(-k), k >= HISTORY ? 1 : 0);
      if (j !== null) return j;
    }
    return null;
  }

  private find(h: number[], allowed: number): number | null {
    const k = h.length;
    let best: number | null = null;
    let bestDist = Infinity;
    for (let e = k - 1; e < this.seq.length; e++) {
      // nốt cuối phải khớp: đó là nốt đang vang
      if (!match(h[k - 1], this.seq[e])) continue;
      let bad = 0;
      for (let i = 0; i < k - 1 && bad <= allowed; i++) {
        if (!match(h[i], this.seq[e - k + 1 + i])) bad++;
      }
      if (bad > allowed) continue;
      const dist = e >= this._pos ? e - this._pos : (this._pos - e) * 1.5;
      if (dist < bestDist) { best = e; bestDist = dist; }
    }
    return best;
  }
}
