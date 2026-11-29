import { describe, expect, it } from 'vitest';
import { NoteSegmenter, SongFollower, type FollowReading } from './followAlong';

const r = (nearest: number, rms = 0.1, cents = 5): FollowReading => ({ nearest, cents, rms });

/** một nốt thổi đều trong `n` khung, rồi khoảng lặng `gap` khung */
function blow(f: { feed(x: FollowReading | null): unknown }, midi: number, n = 8, gap = 4) {
  for (let i = 0; i < n; i++) f.feed(r(midi));
  for (let i = 0; i < gap; i++) f.feed(null);
}

describe('NoteSegmenter', () => {
  it('cần vài khung giữ cùng cao độ mới tính là nốt, tiếng lướt qua bị bỏ', () => {
    const s = new NoteSegmenter();
    const out: (number | null)[] = [];
    // lướt qua 62 hai khung rồi tới 64
    for (const x of [62, 62, 64, 64, 64, 64, 64]) out.push(s.feed(r(x)));
    expect(out.filter((x) => x !== null)).toEqual([64]);
  });

  it('cùng nốt lặp lại có khoảng lặng ở giữa là ba nốt', () => {
    const s = new NoteSegmenter();
    const out: number[] = [];
    const feed = (x: FollowReading | null) => { const m = s.feed(x); if (m !== null) out.push(m); };
    for (let k = 0; k < 3; k++) blow({ feed }, 67);
    expect(out).toEqual([67, 67, 67]);
  });

  it('lặng 1–2 khung giữa chừng không cắt nốt', () => {
    const s = new NoteSegmenter();
    const out: number[] = [];
    for (const x of [67, 67, 67, 67, 67, null, null, 67, 67, 67, 67, 67]) { const m = s.feed(x === null ? null : r(x)); if (m !== null) out.push(m); }
    expect(out).toEqual([67]);
  });

  it('đàn gảy: tiếng nhỏ dần rồi bật to lại cùng nốt là nốt mới', () => {
    const s = new NoteSegmenter();
    const out: number[] = [];
    const levels = [0.2, 0.18, 0.15, 0.12, 0.09, 0.07, 0.05, 0.2, 0.17, 0.14, 0.1, 0.07, 0.05, 0.21, 0.18];
    for (const v of levels) { const m = s.feed(r(60, v)); if (m !== null) out.push(m); }
    // khung đầu chỉ là ứng viên; nốt đầu được nhận ở khung thứ 4
    expect(out).toEqual([60, 60, 60]);
  });

  it('âm lượng dao động nhẹ (rung hơi) không bị tính là nốt mới', () => {
    const s = new NoteSegmenter();
    const out: number[] = [];
    for (let i = 0; i < 40; i++) { const m = s.feed(r(60, 0.1 + 0.03 * Math.sin(i))); if (m !== null) out.push(m); }
    expect(out).toEqual([60]);
  });

  it('nốt lệch quá 50 cent coi như không rõ', () => {
    const s = new NoteSegmenter();
    const out: number[] = [];
    for (let i = 0; i < 8; i++) { const m = s.feed(r(60, 0.1, 70)); if (m !== null) out.push(m); }
    expect(out).toEqual([]);
  });
});

describe('SongFollower', () => {
  // Đô Rê Mi Fa Sol La Si Đô cao, rồi đoạn hai Sol Sol La Sol Đô Si
  const seq = [60, 62, 64, 65, 67, 69, 71, 72, 55, 55, 57, 55, 60, 59];

  it('chơi đúng thì đi lần lượt từng nốt', () => {
    const f = new SongFollower(seq);
    expect(f.pos).toBe(-1);
    blow(f, 60); expect(f.pos).toBe(0);
    blow(f, 62); expect(f.pos).toBe(1);
    blow(f, 64); expect(f.pos).toBe(2);
  });

  it('thổi sai một nốt thì giữ nguyên chỗ, thổi đúng lại đi tiếp', () => {
    const f = new SongFollower(seq, 1);
    blow(f, 61);
    expect(f.pos).toBe(1);
    expect(f.lost).toBe(false);
    blow(f, 64);
    expect(f.pos).toBe(2);
  });

  it('bỏ một nốt thì nhảy tới ngay; bỏ hai nốt trở lên thì chờ nốt sau xác nhận', () => {
    const f = new SongFollower(seq, 0);
    blow(f, 64); // bỏ Rê
    expect(f.pos).toBe(2);
    const g = new SongFollower(seq, 0);
    blow(g, 65); // bỏ Rê, Mi: có thể chỉ là tiếng nhiễu
    expect(g.pos).toBe(0);
    blow(g, 67); // nốt sau khớp tiếp: đúng là đã bỏ nốt
    expect(g.pos).toBe(4);
  });

  it('nốt lệch quãng tám vẫn khớp, nhưng nốt đúng hẳn được ưu tiên', () => {
    const f = new SongFollower(seq, 0);
    blow(f, 74); // Rê cao một quãng tám
    expect(f.pos).toBe(1);
    // nốt kế lệch quãng tám, nốt sau nữa đúng hẳn: chọn nốt đúng hẳn
    const g = new SongFollower([60, 74, 62], 0);
    blow(g, 62);
    expect(g.pos).toBe(2);
    // nốt đúng hẳn ở quá xa (bỏ 3 nốt): chọn nốt kế lệch quãng tám
    const h = new SongFollower([60, 74, 64, 65, 62], 0);
    blow(h, 62);
    expect(h.pos).toBe(1);
  });

  it('chơi lại vài nốt thì lùi lại khi nốt sau xác nhận', () => {
    const f = new SongFollower(seq, 4);
    blow(f, 64); // quay lại Mi: một nốt thì chưa lùi
    expect(f.pos).toBe(4);
    blow(f, 65);
    expect(f.pos).toBe(3);
    blow(f, 67);
    expect(f.pos).toBe(4);
  });

  it('nốt lặp: Sol Sol La Sol theo đúng từng nốt', () => {
    const f = new SongFollower(seq, 7);
    blow(f, 55); expect(f.pos).toBe(8);
    blow(f, 55); expect(f.pos).toBe(9);
    blow(f, 57); expect(f.pos).toBe(10);
    blow(f, 55); expect(f.pos).toBe(11);
  });

  it('nhảy sang đoạn khác: lạc chỗ rồi tự tìm lại', () => {
    // đoạn sau dùng toàn nốt thăng, không trùng tên nốt nào ở đoạn đầu
    const long = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 61, 63, 66, 68, 70];
    const f = new SongFollower(long, 0);
    // chơi luôn từ nốt 10 trở đi, xa ngoài tầm nhìn trước
    blow(f, 61); blow(f, 63); blow(f, 66);
    expect(f.pos).toBe(0);
    expect(f.lost).toBe(true);
    blow(f, 68);
    expect(f.pos).toBe(13);
    expect(f.lost).toBe(false);
    blow(f, 70);
    expect(f.pos).toBe(14);
  });

  it('nhiều nốt sai liền không khớp đoạn nào thì báo đang lạc, chỗ cũ giữ nguyên', () => {
    const f = new SongFollower(seq, 2);
    blow(f, 61); blow(f, 63); blow(f, 66);
    expect(f.lost).toBe(true);
    expect(f.pos).toBe(2);
    // chơi tiếp đúng đoạn sau đó vài nốt thì tìm lại được
    blow(f, 67); blow(f, 69); blow(f, 71);
    expect(f.lost).toBe(false);
    expect(f.pos).toBe(6);
  });

  it('lặng hay tiếng không rõ không làm thay đổi gì', () => {
    const f = new SongFollower(seq, 3);
    for (let i = 0; i < 50; i++) f.feed(null);
    for (let i = 0; i < 3; i++) f.feed(r(80)); // tiếng lạ thoáng qua
    expect(f.pos).toBe(3);
    expect(f.lost).toBe(false);
  });

  it('reset: chạm nốt khác thì theo từ đó', () => {
    const f = new SongFollower(seq, 0);
    f.reset(9);
    blow(f, 57);
    expect(f.pos).toBe(10);
  });

  // Kìa con bướm vàng (Đô Rê Mi Đô ×2, Mi Fa Sol ×2, …): nhiều nốt lặp, đoạn sau giống đoạn trước
  const song = [60, 62, 64, 60, 60, 62, 64, 60, 64, 65, 67, 64, 65, 67, 67, 69, 67, 65, 64, 60, 67, 69, 67, 65, 64, 60, 60, 55, 60, 60, 55, 60];

  it('nhạc cụ thật: chen tiếng nhiễu (bồi âm, tiếng lướt, nốt lạ) vẫn đi đúng thứ tự, không nhảy lung tung', () => {
    const f = new SongFollower(song);
    // tiếng nhiễu lấy từ chính các nốt trong bài (dễ trùng nốt phía trước nhất), đổi dần
    const noise = [67, 72, 65, 55, 69, 76, 62, 64, 48, 71];
    for (let t = 0; t < song.length; t++) {
      blow(f, song[t]);
      expect(f.pos).toBe(t);
      if (t % 2 === 1) {
        blow(f, noise[t % noise.length], 5, 3);
        // nhiễu không kéo đi quá một nốt, không lùi
        expect(f.pos).toBeGreaterThanOrEqual(t);
        expect(f.pos).toBeLessThanOrEqual(t + 1);
      }
    }
    expect(f.lost).toBe(false);
  });

  it('nhạc cụ thật: tiếng vang / gảy lại cùng nốt và nhầm quãng tám giữa chừng không làm nhảy', () => {
    const f = new SongFollower(song);
    for (let t = 0; t < 12; t++) {
      blow(f, song[t]);
      // chỗ bài có hai nốt giống nhau liền thì tiếng vang / bồi âm không phân biệt được với nốt kế, bỏ qua
      if (song[t + 1] === song[t]) continue;
      blow(f, song[t] + 12, 5, 3); // bồi âm quãng tám
      blow(f, song[t], 5, 3); // tiếng vang
      expect(f.pos).toBe(t);
    }
  });

  it('chơi hết bài rồi chơi lại từ đầu thì quay về đầu bài', () => {
    const f = new SongFollower(song);
    for (const m of song) blow(f, m);
    expect(f.pos).toBe(song.length - 1);
    blow(f, song[0]); blow(f, song[1]);
    expect(f.pos).toBe(1);
    for (let t = 2; t < 5; t++) blow(f, song[t]);
    expect(f.pos).toBe(4);
  });
});
