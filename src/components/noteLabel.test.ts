import { describe, expect, it } from 'vitest';
import { noteLabel } from './TabView';

describe('nhãn đọc màn hình của nốt theo nhạc cụ', () => {
  it('kèn harmonica: thổi / hút lỗ, bấm gạt', () => {
    expect(noteLabel('4', 60, 'diatonic', 'letter')).toBe('thổi lỗ 4');
    expect(noteLabel('-4', 62, 'diatonic', 'letter')).toBe('hút lỗ 4');
    expect(noteLabel('-5<', 66, 'chromatic', 'letter')).toBe('hút lỗ 5 bấm gạt');
  });
  it('guitar / ukulele: dây, phím, tên nốt — không nói "thổi lỗ"', () => {
    expect(noteLabel('3.0', 55, 'guitar6', 'letter')).toBe('dây 3 phím 0, nốt G');
    expect(noteLabel('1.3', 72, 'ukulele4', 'solfege')).toMatch(/^dây 1 phím 3, nốt Đô/);
  });
  it('đàn tranh: dây và nhấn', () => {
    expect(noteLabel('5', 67, 'tranh16', 'letter')).toBe('dây 5, nốt G');
    expect(noteLabel('5^', 68, 'tranh16', 'letter')).toBe('dây 5, nhấn nửa cung, nốt Ab');
  });
  it('kalimba: số phím và quãng tám', () => {
    expect(noteLabel('1°', 72, 'kalimba17', 'letter')).toBe('phím 1, quãng tám trên, nốt C');
  });
  it('sáo, pianica, organ: tên nốt', () => {
    expect(noteLabel('F4', 65, 'recorderAlto', 'letter')).toBe('nốt F');
    expect(noteLabel('C4', 60, 'organ61', 'letter')).toBe('nốt C');
  });
});
