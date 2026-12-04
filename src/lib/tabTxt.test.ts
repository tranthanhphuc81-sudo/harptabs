import { describe, expect, it } from 'vitest';
import { blankSong } from './db';
import { songToText, txtFileContent } from './tabTxt';
import { parseTab } from './tabText';

const song = blankSong({
  id: 'a', title: 'Đêm đông', artist: 'Nguyễn Văn Thương', harpKey: 'G', position: 1, bpm: 72, timeSig: '3/4',
  body: '# Đoạn 1\r\n4 -4:2 5:0.5 r\r\nĐêm đông lạnh\r\n\r\n', notes: 'Thổi chậm',
});
const BOM = String.fromCharCode(0xfeff);
const lines = (s: string) => s.split('\n');

describe('xuất file .txt / chép tab', () => {
  it('file .txt có BOM (Notepad nhận đúng tiếng Việt) và xuống dòng kiểu Windows cả trong tab', () => {
    const file = txtFileContent(songToText(song));
    expect(file.startsWith(BOM)).toBe(true);
    expect(file.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(file.slice(1).split('\r\n')).toEqual(lines(songToText(song)));
  });

  it('chữ chép vào bộ nhớ tạm: không BOM, không \\r', () => {
    const txt = songToText(song);
    expect(txt.startsWith(BOM)).toBe(false);
    expect(txt).not.toContain('\r');
  });

  it('đầu có tên bài, tác giả, nhạc cụ, nhịp, tempo; rồi tab, ghi chú, chú thích ký hiệu', () => {
    const txt = songToText(song);
    expect(lines(txt)).toEqual([
      'Đêm đông',
      'Nguyễn Văn Thương',
      'Kèn G · Vị trí 1 · 3/4 · 72 bpm',
      '',
      '# Đoạn 1',
      '4 -4:2 5:0.5 r',
      'Đêm đông lạnh',
      '',
      'Ghi chú:',
      'Thổi chậm',
      '',
      '—',
      'Ký hiệu: "4" = thổi lỗ 4, "-4" = hút lỗ 4, ":2" = giữ 2 phách, ":1/2" = nửa phách, "r" = nghỉ',
      expect.stringContaining('https://'),
      '',
    ]);
  });

  it('phần tab dán lại vào app vẫn đọc ra đúng các nốt', () => {
    const tab = lines(songToText(song)).slice(4, 7).join('\n');
    const back = parseTab(tab, 'G').sections[0].lines[0];
    expect(back.kind === 'tab' && back.events.map((e) => [e.token, e.beats, e.lyric])).toEqual([
      ['4', 1, 'Đêm'], ['-4', 2, 'đông'], ['5', 0.5, 'lạnh'], [null, 1, undefined],
    ]);
  });

  it('bài lời + hợp âm xuất phần lời; guitar có capo; không có ký hiệu thì không chú thích', () => {
    const txt = songToText(blankSong({
      title: '', harpType: 'guitar6', harpKey: 'C', songKey: 'Am', capo: 2, timeSig: '4/4', bpm: 90,
      body: '', sheet: '[Am]Một ngày [G]mới',
    }));
    expect(lines(txt).slice(0, 4)).toEqual(['Chưa đặt tên', 'Guitar · Giọng Am · 4/4 · 90 bpm · Capo phím 2', '', '[Am]Một ngày [G]mới']);
    expect(txt).not.toContain('Ký hiệu');
    const gt = lines(songToText(blankSong({ harpType: 'guitar6', body: '3.0 2.1' })));
    expect(gt).toContain('Ký hiệu: "3.0" = dây 3, phím 0 (buông)');
    expect(txt).not.toContain('Ghi chú');
  });
});
