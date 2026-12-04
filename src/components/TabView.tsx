import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { HarpKey, HarpType, holeCount, isFingered, isFretted, isKalimba, isTranh, isTwoRowChromatic, midiToName, nameToMidi, NoteNameStyle } from '../lib/harp';
import { FingeringIcon, fingeringOf } from './Fingering';
import { FretTokenText } from './Fretboard';
import { BAU_GLYPH } from './DanBau';
import { FlatEvent, ParsedTab, TabLine } from '../lib/tabText';
import type { ChordSegment } from '../audio/harmony';
import { t } from '../lib/i18n';
import { tl } from '../lib/i18nData';

interface Props {
  parsed: ParsedTab;
  flat: FlatEvent[];
  active?: number | null;
  /** nốt đang được chọn để sửa (viền riêng, không đổi theo nhạc đang chạy) */
  selected?: number | null;
  /** chế độ Theo dõi: mấy nốt sắp chơi (chỉ số flat, gần nhất trước) — tô đậm nhạt dần; trang cuộn để thấy nhiều dòng sắp tới */
  upcoming?: number[] | null;
  onNoteClick?: (flatIndex: number) => void;
  showNames?: boolean;
  nameStyle?: NoteNameStyle;
  size?: 's' | 'm' | 'l';
  compact?: boolean;
  /** hiện hợp âm đệm trên nốt; chạm vào để chọn hợp âm khác */
  chords?: ChordSegment[] | null;
  onChordClick?: (seg: ChordSegment) => void;
  /** loại nhạc cụ: sáo dọc hiện tên nốt kèm hình thế bấm dưới mỗi nốt */
  harpType?: HarpType;
  /** tông (sáo trúc: tông sáo, để tra thế bấm) */
  harpKey?: HarpKey;
  /** bàn phím: số ngón tay phải theo vị trí nốt trong `flat` (null = không ghi) */
  fingerNums?: (number | null)[] | null;
  /** các nốt có ngón chọn tay (vẽ đậm) */
  manualFingers?: Set<number>;
}

export function TokenText({ token, nameStyle, strings }: { token: string; nameStyle?: NoteNameStyle; strings?: number }) {
  // đàn bầu: điểm bồi (½ ⅓ ¼…), nắn cần lên / xuống mấy nửa cung
  const bau = /^b([1-8])(?:([+-])([1-3]))?$/.exec(token);
  if (bau) return <>{BAU_GLYPH[Number(bau[1])]}{bau[2] && <sup className="tok-press">{bau[2] === '+' ? '↑' : '↓'}{bau[3]}</sup>}</>;
  // đàn tranh: số dây, ^ = nhấn nửa cung, ^^ = nhấn một cung
  const tr = /^(\d+)(\^{1,2})$/.exec(token);
  if (tr) return <>{tr[1]}<sup className="tok-press">{tr[2].length === 2 ? '↑1' : '↑½'}</sup></>;
  // guitar / ukulele: dây.phím vẽ như một cột tab
  if (/^[1-6]\.\d{1,2}$/.test(token)) return <FretTokenText token={token} strings={strings ?? 6} />;
  // kalimba: số 1–7, chấm trên = lên quãng tám (1°, 1°°)
  const k = /^([1-7])(°{1,2})$/.exec(token);
  if (k) return <span className="tok-kal"><span className="kal-dots" aria-hidden="true">{'•'.repeat(k[2].length)}</span>{k[1]}</span>;
  // sáo dọc: tên nốt có quãng tám (F4, Bb5) → tên theo kiểu đang chọn, quãng tám viết nhỏ
  const n = /^([A-G][#b]?)(\d)$/.exec(token);
  if (n) {
    const name = nameStyle === 'solfege' ? midiToName(nameToMidi(token)!, 'solfege', false) : n[1];
    return <>{name}<sub className="tok-oct">{n[2]}</sub></>;
  }
  const m = /^(-?)(\d+)('*)(o?)(<?)$/.exec(token);
  if (!m) return <>{token}</>;
  return (
    <>
      {m[1] && <span className="tok-sign">−</span>}
      {m[2]}
      {m[3] && <sup className="tok-bend">{m[3].replace(/'/g, '′')}</sup>}
      {m[4] && <sup className="tok-over">o</sup>}
      {m[5] && <sup className="tok-slide">&lt;</sup>}
    </>
  );
}

/** nhãn đọc màn hình của một nốt, theo cách chơi của từng nhạc cụ (kèn: thổi / hút lỗ; guitar: dây, phím; tranh: dây…) */
export function noteLabel(token: string, midi: number | null, harpType: HarpType | undefined, nameStyle: NoteNameStyle): string {
  if (!isFingered(harpType)) {
    const draw = token.startsWith('-');
    return t('{0} lỗ {1}{2}', draw ? t('hút') : t('thổi'), token.replace('-', '').replace('<', harpType && isTwoRowChromatic(harpType) ? t(' hàng trên') : t(' bấm gạt')), '');
  }
  const name = midi !== null ? midiToName(midi, nameStyle, false) : '';
  const withName = (s: string) => (name ? `${s}, ${t('nốt {0}', name)}` : s);
  const fret = /^([1-6])\.(\d{1,2})$/.exec(token);
  if (fret) return withName(t('dây {0} phím {1}', fret[1], fret[2]));
  const tr = /^(\d+)(\^{0,2})$/.exec(token);
  if (tr && isTranh(harpType)) return withName(t('dây {0}', tr[1]) + (tr[2] ? (tr[2].length === 2 ? t(', nhấn một cung') : t(', nhấn nửa cung')) : ''));
  if (isKalimba(harpType)) return withName(t('phím {0}', token.replace(/°/g, '')) + (token.includes('°°') ? t(', hai quãng tám trên') : token.includes('°') ? t(', quãng tám trên') : ''));
  return name ? t('nốt {0}', name) : token;
}

interface LineProps {
  events: TabLine['events'];
  si: number;
  li: number;
  index: Map<string, number>;
  /** nốt đang sáng nếu nằm trong dòng này, không thì -1 (dòng khác giữ nguyên, không vẽ lại) */
  active: number;
  selected: number;
  /** nốt sắp chơi trong dòng này: "chỉ số flat:bậc" cách nhau dấu phẩy (chuỗi để dòng khác không phải vẽ lại) */
  next: string;
  clickable: boolean;
  onNote: (fi: number) => void;
  showNames?: boolean;
  nameStyle: NoteNameStyle;
  chordsAt: Map<number, ChordSegment[]> | null;
  onChord: (seg: ChordSegment) => void;
  harpType?: HarpType;
  harpKey?: HarpKey;
  fingerNums?: (number | null)[] | null;
  manualFingers?: Set<number>;
}

const Line = memo(function Line({ events, si, li, index, active, selected, next, clickable, onNote, showNames, nameStyle, chordsAt, onChord, harpType, harpKey, fingerNums, manualFingers }: LineProps) {
  // guitar / ukulele: ô nốt cao hơn để số phím ở dây trên cùng / dưới cùng nằm trọn trong ô
  const fretStrings = harpType && isFretted(harpType) ? holeCount(harpType) : undefined;
  const nextLevel = new Map<number, number>();
  if (next) for (const part of next.split(',')) { const [fi, lv] = part.split(':'); nextLevel.set(Number(fi), Number(lv)); }
  return (
    <div className="tabline">
      {events.map((ev, ei) => {
        const fi = index.get(`${si}.${li}.${ei}`) ?? -1;
        const isRest = ev.token === null;
        const draw = !!ev.token?.startsWith('-');
        const bad = !isRest && ev.midi === null;
        const cls = ['nt', isRest ? 'rest' : draw ? 'draw' : 'blow', bad ? 'bad' : '', fi === active ? 'is-active' : '', fi === selected ? 'is-selected' : '', nextLevel.has(fi) ? `is-next is-next-${nextLevel.get(fi)}` : '']
          .filter(Boolean).join(' ');
        const label = isRest ? t('nghỉ {0} phách', ev.beats) : noteLabel(ev.token!, ev.midi, harpType, nameStyle) + (ev.lyric ? `, ${ev.lyric}` : '');
        const note = (
          <button
            type="button"
            key={ei}
            data-i={fi}
            className={cls}
            style={{ ['--b' as string]: Math.min(ev.beats, 4) }}
            onClick={clickable ? () => onNote(fi) : undefined}
            tabIndex={clickable ? 0 : -1}
            aria-label={label}
          >
            {fingerNums && <span className={`nt-fnum${manualFingers?.has(fi) ? ' manual' : ''}`} aria-label={fingerNums[fi] ? t('ngón {0}', fingerNums[fi]) : undefined}>{fingerNums[fi] ?? ' '}</span>}
            {showNames && <span className="nt-name">{ev.midi !== null ? midiToName(ev.midi, nameStyle, false) : ''}</span>}
            <span className={fretStrings ? `nt-hole fret s${fretStrings}` : 'nt-hole'}>{isRest ? '–' : <TokenText token={ev.token!} nameStyle={nameStyle} strings={fretStrings} />}</span>
            {harpType && !isRest && !isFretted(harpType) && (() => { const f = fingeringOf(ev.token, harpType, harpKey); return f ? <span className="nt-finger"><FingeringIcon fingers={f} size="s" /></span> : null; })()}
            <span className="nt-lyric">{ev.lyric ? ev.lyric + (ev.hyphen ? '-' : '') : ' '}</span>
          </button>
        );
        if (!chordsAt) return note;
        const segs = chordsAt.get(fi);
        return (
          <span key={ei} className="nt-cell">
            <span className="nt-chords">
              {segs?.map((seg) => (
                <button key={seg.start} type="button" className={`nt-chord${seg.manual ? ' manual' : ''}`}
                  onClick={() => onChord(seg)}
                  aria-label={t('Hợp âm {0}{1}, chạm để đổi', seg.chord.name, seg.manual ? t(' (chọn tay)') : t(' (tự đoán)'))}>
                  {seg.chord.name}
                </button>
              ))}
            </span>
            {note}
          </span>
        );
      })}
    </div>
  );
});

/** Khoảng màn hình không bị thanh điều khiển (.playerbar), hàng nút Nghe thử / Lưu (.preview-actions) và thanh menu (.nav) dính ở dưới che */
export function visibleBand(): [number, number] {
  const h = window.innerHeight;
  let bottom = h;
  for (const sel of ['.playerbar', '.preview-actions', '.nav']) {
    const r = document.querySelector(sel)?.getBoundingClientRect();
    // chỉ tính khi thanh đang nằm ở nửa dưới màn hình (thanh điều khiển cuộn theo trang khi ở cuối bài)
    if (r && r.height > 0 && r.top > h * 0.15 && r.top < bottom) bottom = r.top;
  }
  return [0, bottom];
}

function TabViewInner({ parsed, flat, active, selected, upcoming, onNoteClick, showNames, nameStyle = 'letter', size = 'm', compact, chords, onChordClick, harpType, harpKey, fingerNums, manualFingers }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const lastLine = useRef<string>('');
  // hàm bấm nốt / hợp âm giữ cố định giữa các lần vẽ (trang cha tạo hàm mới mỗi lần) để các dòng không phải vẽ lại
  const noteRef = useRef(onNoteClick);
  noteRef.current = onNoteClick;
  const chordRef = useRef(onChordClick);
  chordRef.current = onChordClick;
  const onNote = useCallback((fi: number) => noteRef.current?.(fi), []);
  const onChord = useCallback((seg: ChordSegment) => chordRef.current?.(seg), []);

  const index = useMemo(() => {
    const m = new Map<string, number>();
    flat.forEach((f, i) => m.set(`${f.sectionIndex}.${f.lineIndex}.${f.eventIndex}`, i));
    return m;
  }, [flat]);

  // khúc hợp âm gắn vào nốt đang vang ở đầu khúc
  const chordsAt = useMemo(() => {
    if (!chords) return null;
    const m = new Map<number, ChordSegment[]>();
    let i = 0;
    for (const seg of chords) {
      while (i < flat.length - 1 && flat[i].start + flat[i].beats <= seg.start + 1e-6) i++;
      const list = m.get(i) ?? [];
      list.push(seg);
      m.set(i, list);
    }
    return m;
  }, [chords, flat]);

  // Theo dõi mà chưa chơi nốt nào: bám theo nốt sắp chơi đầu tiên
  const following = upcoming != null;
  const anchor = active ?? (following ? upcoming[0] ?? null : null);
  useEffect(() => {
    if (anchor == null || !ref.current) return;
    const f = flat[anchor];
    if (!f) return;
    const lineKey = `${f.sectionIndex}.${f.lineIndex}`;
    const lineChanged = lineKey !== lastLine.current;
    lastLine.current = lineKey;
    const el = ref.current.querySelector(`[data-i="${anchor}"]`);
    if (!el) return;
    // vùng nhìn thấy thật: trừ thanh điều khiển và thanh menu dính ở cuối màn hình
    const [top, bottom] = visibleBand();
    const r = el.getBoundingClientRect();
    const margin = Math.min(72, (bottom - top) / 4);
    const hidden = r.top < top + margin || r.bottom > bottom - margin;
    // sang dòng mới, hoặc nốt (dòng dài xuống hàng) trôi vào sau thanh điều khiển: đưa nốt về giữa vùng nhìn thấy
    // (Theo dõi: đưa lên khoảng 1/3 trên để thấy nhiều dòng sắp chơi hơn)
    if (!lineChanged && !hidden) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const target = following ? top + (bottom - top) * 0.35 : (top + bottom) / 2;
    window.scrollBy({ top: (r.top + r.bottom) / 2 - target, behavior: reduce ? 'auto' : 'smooth' });
  }, [anchor, flat, following]);

  // nốt sắp chơi gom theo dòng: "s.l" → "fi:bậc,fi:bậc"
  const nextByLine = useMemo(() => {
    const m = new Map<string, string>();
    upcoming?.forEach((fi, k) => {
      const f = flat[fi];
      if (!f) return;
      const key = `${f.sectionIndex}.${f.lineIndex}`;
      const part = `${fi}:${k + 1}`;
      m.set(key, m.has(key) ? `${m.get(key)},${part}` : part);
    });
    return m;
  }, [upcoming, flat]);

  // nốt vừa chọn để sửa: đưa lên vùng nhìn thấy, không để thanh điều khiển / bảng sửa che
  useEffect(() => {
    if (selected == null || !ref.current) return;
    const el = ref.current.querySelector(`[data-i="${selected}"]`);
    if (!el) return;
    const [top, bottom] = visibleBand();
    const r = el.getBoundingClientRect();
    const margin = Math.min(72, (bottom - top) / 4);
    if (r.top >= top + margin && r.bottom <= bottom - margin) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: (r.top + r.bottom) / 2 - (top + bottom) / 2, behavior: reduce ? 'auto' : 'smooth' });
  }, [selected]);

  if (!parsed.sections.length) return <p className="muted">{t('Chưa có nốt nào.')}</p>;
  const act = active != null ? flat[active] : undefined;
  const sel = selected != null ? flat[selected] : undefined;

  return (
    <div ref={ref} className={`tabview size-${size}${compact ? ' compact' : ''}`}>
      {parsed.sections.map((sec, si) => (
        <section key={si} className="tab-section">
          {sec.title && <h3 className="tab-section-title">{tl(sec.title)}</h3>}
          {sec.lines.map((line, li) =>
            line.kind === 'note' ? (
              <p key={li} className="tab-note-line">{line.text}</p>
            ) : (
              <Line key={li} events={line.events} si={si} li={li} index={index}
                active={act && act.sectionIndex === si && act.lineIndex === li ? active! : -1}
                selected={sel && sel.sectionIndex === si && sel.lineIndex === li ? selected! : -1}
                next={nextByLine.get(`${si}.${li}`) ?? ''}
                clickable={!!onNoteClick} onNote={onNote} showNames={showNames} nameStyle={nameStyle}
                chordsAt={chordsAt} onChord={onChord} harpType={harpType} harpKey={harpKey} fingerNums={fingerNums} manualFingers={manualFingers} />
            ),
          )}
        </section>
      ))}
    </div>
  );
}

export const TabView = memo(TabViewInner);
