/**
 * Xuất bài ra file văn bản (.txt) để đọc / in / gửi bằng bất kỳ app nào:
 * đầu file là tên bài, nhạc cụ, nhịp; thân là tab đúng như lưu trong app (dán lại vào "Nhập bài → Dán tab" được);
 * cuối là ghi chú của bài và một dòng giải thích ký hiệu thời lượng.
 * Cùng nội dung dùng cho nút "Chép tab" (chép vào bộ nhớ tạm, không có BOM).
 */
import type { Song } from './types';
import { harpName, harpTypeOf, isChromatic, isFingered, isFretted, isTremolo } from './harp';
import { t as tx } from './i18n';
import { tl } from './i18nData';
import { BRAND } from '../appConfig';

export function songToText(song: Song): string {
  const type = harpTypeOf(song);
  const out: string[] = [tl(song.title.trim()) || tx('Chưa đặt tên')];
  if (song.artist?.trim()) out.push(song.artist.trim());

  const meta = [harpName(song.harpKey, type)];
  if (song.position && !isChromatic(type) && !isTremolo(type) && !isFingered(type)) meta.push(tx('Vị trí {0}', song.position));
  if (song.songKey) meta.push(tx('Giọng {0}', song.songKey));
  meta.push(song.timeSig, `${song.bpm} bpm`);
  if (song.capo) meta.push(tx('Capo phím {0}', song.capo));
  out.push(meta.join(' · '), '');

  const body = (song.sheet ?? song.body).replace(/\r\n?/g, '\n').replace(/\s+$/, '')
    // tên đoạn của bài mẫu: dịch như trên màn hình
    .replace(/^#[ \t]*(.+)$/gm, (_, h: string) => `# ${tl(h.trim())}`);
  out.push(body);

  if (song.notes?.trim()) out.push('', `${tx('Ghi chú')}:`, tl(song.notes.trim()));

  out.push('', '—');
  // chỉ giải thích ký hiệu có trong bài (bài lời + hợp âm không có)
  if (!song.sheet) {
    const legend: string[] = [];
    // ký hiệu nốt khó đoán khi đọc ngoài app
    if (isFretted(type)) legend.push(tx('"3.0" = dây 3, phím 0 (buông)'));
    else if (type === 'diatonic' && /(^|\s)-\d/m.test(body)) legend.push(tx('"4" = thổi lỗ 4, "-4" = hút lỗ 4'));
    if (/\S:\d/.test(body)) legend.push(tx('":2" = giữ 2 phách, ":1/2" = nửa phách'));
    if (/(^|\s)[rR](:|\s|$)/m.test(body)) legend.push(tx('"r" = nghỉ'));
    if (legend.length) out.push(`${tx('Ký hiệu')}: ${legend.join(', ')}`);
  }
  out.push(`${BRAND.name} · ${BRAND.url}`);
  return `${out.join('\n')}\n`;
}

const BOM = String.fromCharCode(0xfeff);

/** Nội dung file .txt: BOM để Notepad / app đọc file cũ nhận đúng tiếng Việt có dấu; xuống dòng kiểu Windows cho Notepad đời cũ */
export function txtFileContent(text: string): string {
  return BOM + text.replace(/\r?\n/g, '\r\n');
}

export function downloadText(text: string, filename: string) {
  const blob = new Blob([txtFileContent(text)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
