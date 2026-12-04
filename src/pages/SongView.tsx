import { ChordStrip } from '../components/Fretboard';
import { KeyboardChordStrip } from '../components/Keyboard';
import { rightHandFingering } from '../lib/pianoFingering';
import { usePracticeTimer } from '../lib/practiceLog';
import { ChordSheet, strumHint } from '../components/ChordSheet';
import { StrumStrip } from '../components/StrumStrip';
import { STYLE_OPTIONS } from '../audio/patterns';
import { SheetView } from '../components/SheetView';
import { buildArpeggio } from '../lib/arpeggio';
import { chordsFromSheet, parseSheet, sheetChords, sheetPlayback, sheetSlots } from '../lib/chordSheet';
import { SheetApplyDialog } from '../components/SheetApplyDialog';
import { bestCapo, MAX_CAPO, shapeName, soundingName } from '../lib/capo';
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db, deleteSongs, downloadJson, exportOne, newId, slugify } from '../lib/db';
import { BRAND, IS_HARMONICA_APP, SHOWN_HARP_TYPES } from '../appConfig';
import { HARP_KEYS, HARP_TYPE_LABEL, HarpKey, harpKeyLabel, HarpType, harpName, harpTypeOf, isChromatic, isFingered, isFixedKey, isFretted, isKalimba, isDanBau, isOcarina, isPianica, isOrgan, isKeyboard, isTranh, isRecorder, isSaoTruc, isTremolo, isTwoRowChromatic, midiToName, midiToHz, harpLayout, parseToken, recorderKey, songTonality } from '../lib/harp';
import { countTechniques, flatten, parseTab } from '../lib/tabText';
import { rekeyBody } from '../lib/converter';
import { beatsPerBar, Song } from '../lib/types';
import { TabView, visibleBand } from '../components/TabView';
import { HarpDiagram } from '../components/HarpDiagram';
import { PlayerBar } from '../components/PlayerBar';
import { usePlayer } from '../components/usePlayer';
import { useWakeLock } from '../components/useWakeLock';
import { shareSong } from '../lib/share';
import { loadPractice, PracticeRecord, PracticeSummary, recordPractice, WaitScorer } from '../lib/practiceScore';
import { PracticeResult } from '../components/PracticeResult';
import { bestHarp, chordForOriginal, isOriginal, loadViewChoice, resolveChoice, saveViewChoice, ViewAs, ViewChoice, viewSong } from '../lib/viewAs';
import type { TabFit } from '../lib/converter';
import { Icon } from '../components/Icon';
import { MoreMenu } from '../components/MoreMenu';
import { downloadText, songToText } from '../lib/tabTxt';
import { SongNotes } from '../components/SongNotes';
import { useScrollHint } from '../components/useScrollHint';

const HELP_KEY = 'harptabs.tabHelpOpen';
import { KeyPlate } from '../components/KeySelect';
import { ScanPageView } from '../components/ScanPageView';
import type { SongScan } from '../lib/scanStore';
import { useAppState } from '../state';
import { MicPitch, PitchReading } from '../audio/pitch';
import { SongFollower } from '../lib/followAlong';
import { previewNote } from '../audio/engine';
import { ChordSegment, harmonizeSegments, parseTonality, segKey, transposeChords, transposeSpans } from '../audio/harmony';
import { getEffectivePrefs, setBeatPrefs, setSongInstrument, useBeatPrefs } from '../audio/beatPrefs';
import { ChordPicker } from '../components/ChordPicker';
import { NoteEditor } from '../components/NoteEditor';
import { LyricEditor } from '../components/LyricEditor';
import { editNote, NoteEdit } from '../lib/tabEdit';
import { suggestInstrument, suggestStyle } from '../audio/suggest';
import { useAutoScroll } from '../components/useAutoScroll';
import { AUTO_SCROLL_MAX, AUTO_SCROLL_MIN, clampScrollPct } from '../lib/autoScroll';
import { t as tx } from '../lib/i18n';
import { tl } from '../lib/i18nData';
import { LangToggle } from '../components/LangToggle';

// màn hình karaoke: tải khi mở
const KaraokeView = lazy(() => import('../components/KaraokeView'));

const PAGE_TURN_KEY = 'harptabs.pageTurn';
/** tự cuộn: có hiện thanh tự cuộn không, và tốc độ (% tempo bài) — theo người chơi, dùng chung mọi bài */
const AUTO_SCROLL_KEY = 'harptabs.autoScroll';
const AUTO_SCROLL_PCT_KEY = 'harptabs.autoScrollPct';

const SHEET_KEY = 'harptabs.chordSheet';
const ARP_KEY = 'harptabs.arpeggio';

export default function SongView() {
  const { id } = useParams();
  // undefined = đang đọc, null = không có bài này (link cũ, bài đã xoá)
  const song = useLiveQuery(async () => (id ? (await db.songs.get(id)) ?? null : null), [id]);
  if (song === undefined) return <div className="page"><p className="muted">{tx('Đang tải…')}</p></div>;
  if (!song) return <div className="page"><p>{tx('Không tìm thấy bài này.')}</p><Link to="/" className="btn btn-ghost">{tx('Về thư viện')}</Link></div>;
  return <SongWithView key={song.id} original={song} />;
}

/** "Xem cho kèn": mặc định tự chọn kèn hợp nhất cho từng bài; chọn tay thì nhớ trên máy này */
function SongWithView({ original }: { original: Song }) {
  const [choice, setChoice] = useState<ViewChoice>(loadViewChoice);
  const onChoice = (c: ViewChoice) => { setChoice(c); saveViewChoice(c); };
  const view = useMemo(() => resolveChoice(original, choice), [original, choice]);
  const { song, fit } = useMemo(() => viewSong(original, view), [original, view]);
  return <SongPlayerView song={song} original={original} fit={fit} view={view} choice={choice} onChoice={onChoice} />;
}

function SongPlayerView({ song, original, fit, view, choice, onChoice }: {
  /** bài đang hiển thị (bản gốc hoặc bản xếp lại cho kèn đang xem) */
  song: Song;
  /** bài gốc trong thư viện — mọi thao tác lưu đều làm trên bài này */
  original: Song;
  fit: TabFit | null;
  view: ViewAs | null;
  choice: ViewChoice;
  onChoice: (c: ViewChoice) => void;
}) {
  const { settings, toast, update } = useAppState();
  const nav = useNavigate();
  const harpType = harpTypeOf(song);
  const chrom = isChromatic(harpType);
  const trem = isTremolo(harpType);
  const rec = isFingered(harpType);
  const parsed = useMemo(() => parseTab(song.body, song.harpKey, harpType), [song.body, song.harpKey, harpType]);
  const bpb = beatsPerBar(song.timeSig);
  // bài chỉ có lời + hợp âm: phát nền theo hợp âm (sự kiện câm giữ nhịp), không có giai điệu
  const sheetData = useMemo(() => {
    if (!song.sheet) return null;
    const ps = parseSheet(song.sheet);
    const slots = sheetSlots(ps.lines, song.sheetBeats ?? bpb);
    return { lines: ps.lines, slots, ...sheetPlayback(slots, bpb === 4 ? 2 : bpb >= 6 && bpb % 2 === 0 ? bpb / 2 : bpb) };
  }, [song.sheet, song.sheetBeats, bpb]);
  const melodyFlat = useMemo(() => sheetData?.flat ?? flatten(parsed), [parsed, sheetData]);
  const stats = useMemo(() => countTechniques(parsed), [parsed]);
  const sections = useMemo(() => parsed.sections.map((s) => tl(s.title)), [parsed]);
  const chordOverrides = sheetData?.overrides ?? song.chords;
  // guitar / ukulele: "Đệm rải" thay giai điệu bằng tab rải hợp âm sinh từ các khúc hợp âm của bài
  const canArp = isFretted(harpType);
  const [arpOn, setArpOn] = useState(() => { try { return canArp && localStorage.getItem(ARP_KEY) === '1'; } catch { return false; } });
  const arp = useMemo(() => {
    if (!canArp || !arpOn) return null;
    const ton = parseTonality(song.songKey || songTonality(song.harpKey, song.position, harpType));
    const segs = harmonizeSegments(melodyFlat, bpb, song.pickupBeats, ton, chordOverrides);
    return buildArpeggio(segs, { inst: harpType === 'ukulele4' ? 'ukulele' : 'guitar', capo: song.capo ?? 0, beatsPerBar: bpb, pickupBeats: song.pickupBeats, lyrics: melodyFlat });
  }, [canArp, arpOn, melodyFlat, bpb, song.pickupBeats, song.songKey, song.harpKey, song.position, song.capo, harpType, chordOverrides]);
  const flat = arp?.flat ?? melodyFlat;

  // tự động tối ưu: mở bài là áp kiểu nhịp hợp nhất (trừ bài để "Không beat" / "Máy đếm nhịp")
  const beatPrefs = useBeatPrefs();
  const autoStyle = useMemo(() => suggestStyle(song, flat), [song, flat]);
  const autoApplied = beatPrefs.auto && song.style !== 'none' && song.style !== 'metronome';
  const p = usePlayer(flat, {
    bpm: song.bpm, tempoScale: 1, beatsPerBar: bpb, pickupBeats: song.pickupBeats,
    style: autoApplied ? autoStyle.style : song.style, melody: true, beat: song.style !== 'none', click: false, countIn: true,
    songKey: song.songKey || songTonality(song.harpKey, song.position, harpType),
    chordOverrides,
    sections,
  });
  // nhạc cụ giai điệu hợp với bài và kiểu nhịp đang phát (chỉ dùng khi tự động, chỉnh tay thì giữ)
  const autoInstrument = useMemo(() => suggestInstrument(song, flat, p.opts.style), [song, flat, p.opts.style]);
  useEffect(() => { setSongInstrument(autoInstrument.instrument); }, [autoInstrument]);
  useEffect(() => () => setSongInstrument(null), []);
  // bài chỉ có lời + hợp âm: không có giai điệu để phát, bật sẵn guitar đệm hát
  const { setOpts } = p;
  useEffect(() => { if (song.sheet) setOpts({ sing: true }); }, [song.sheet, setOpts]);

  // ----- hợp âm đệm: hiện trên tab, chọn tay khi máy đoán sai -----
  const tonality = useMemo(() => parseTonality(song.songKey || songTonality(song.harpKey, song.position, harpType))!, [song.songKey, song.harpKey, song.position, harpType]);
  // guitar / ukulele: bảng lời + hợp âm thay cho tab, capo đổi thế hợp âm
  const fretted = isFretted(harpType);
  const inst = harpType === 'ukulele4' ? 'ukulele' : 'guitar';
  const capo = fretted ? song.capo ?? 0 : 0;
  const [sheet, setSheet] = useState(() => { try { return fretted && localStorage.getItem(SHEET_KEY) === '1'; } catch { return false; } });
  const remember = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* không lưu được thì thôi */ } };
  // "Lời + hợp âm" và "Đệm rải" là hai cách xem thay cho tab giai điệu: bật cái này thì tắt cái kia
  const toggleSheet = () => { const v = !sheet; setSheet(v); remember(SHEET_KEY, v); if (v && arpOn) { setArpOn(false); remember(ARP_KEY, false); } };
  const toggleArp = () => { const v = !arpOn; setArpOn(v); remember(ARP_KEY, v); if (v && sheet) { setSheet(false); remember(SHEET_KEY, false); } };
  const setCapo = (n: number) => { void db.songs.update(song.id, { capo: n || undefined, updatedAt: Date.now() }); };
  // đệm hát: luôn hiện hợp âm trên lời để hát theo
  const showChords = beatPrefs.showChords || !!p.opts.sing || (fretted && sheet) || !!sheetData || isOrgan(harpType);
  const chordSegs = useMemo(
    () => (showChords || arp ? harmonizeSegments(melodyFlat, bpb, song.pickupBeats, tonality, chordOverrides) : null),
    [showChords, arp, melodyFlat, bpb, song.pickupBeats, tonality, chordOverrides],
  );
  // có capo: hiện tên thế bấm (thấp hơn tiếng thật `capo` nửa cung)
  const shownSegs = useMemo(() => (chordSegs && capo ? transposeSpans(chordSegs, -capo) : chordSegs), [chordSegs, capo]);
  const capoHint = useMemo(
    () => (fretted && chordSegs ? bestCapo(chordSegs.map((c) => c.chord.name), inst) : 0),
    [fretted, chordSegs, inst],
  );
  const [chordEdit, setChordEdit] = useState<ChordSegment | null>(null);
  const pickChord = (seg: ChordSegment, picked: string | null) => {
    // chọn theo thế bấm khi có capo → đổi về hợp âm nghe thật
    const name = picked === null ? null : soundingName(picked, capo);
    // đang xem bản đã dịch giọng: lưu hợp âm theo giọng của bài gốc
    const next = { ...(original.chords ?? {}) };
    if (name === null) delete next[segKey(seg.start)];
    else next[segKey(seg.start)] = chordForOriginal(name, fit);
    void db.songs.update(song.id, { chords: Object.keys(next).length ? next : undefined, updatedAt: Date.now() });
  };
  const chordWhere = (seg: ChordSegment) => {
    if (seg.start < song.pickupBeats - 1e-6) return tx('ở ô lấy đà');
    const bar = Math.floor((seg.start - song.pickupBeats) / bpb + 1e-6) + 1;
    const half = Math.abs(((seg.start - song.pickupBeats) % bpb)) > 1e-6;
    return tx('ô nhịp {0}{1}', bar, half ? tx(' (nửa sau)') : '');
  };
  const manualCount = Object.keys(song.chords ?? {}).length;
  // dán bài lời + hợp âm: khớp theo lời rồi ghi thành hợp âm chọn tay
  const [sheetApply, setSheetApply] = useState(false);
  const applySheet = (text: string) => {
    const ps = parseSheet(text);
    const segs = harmonizeSegments(flat, bpb, song.pickupBeats, tonality);
    const r = chordsFromSheet(ps.lines, flat, segs.map((s) => s.start));
    if (!r.matched) { toast(r.total ? tx('Không khớp được lời bài dán với lời trong tab') : tx('Không thấy hợp âm nào trong bài dán')); return; }
    const next: Record<string, string> = {};
    for (const [k, name] of Object.entries(r.overrides)) next[k] = chordForOriginal(name, fit);
    void db.songs.update(song.id, { chords: next, updatedAt: Date.now() });
    setBeatPrefs({ showChords: true });
    toast(tx('Đã đặt {0}/{1} hợp âm theo lời', r.matched, r.total));
  };

  const [focus, setFocus] = useState<number | null>(null);
  const [showDiagram, setShowDiagram] = useState(false);
  const [rekeyOpen, setRekeyOpen] = useState(false);
  const [waitMode, setWaitMode] = useState(false);
  const [waitIdx, setWaitIdx] = useState(0);
  const [heard, setHeard] = useState<PitchReading | null>(null);
  const micRef = useRef<MicPitch | null>(null);
  // chế độ Theo dõi: chơi tự do, app nghe micro đoán đang ở nốt nào (vị trí trong `playable`, -1 = chưa chơi)
  const [followMode, setFollowMode] = useState(false);
  const [followPos, setFollowPos] = useState(-1);
  const [followLost, setFollowLost] = useState(false);
  const followerRef = useRef<SongFollower | null>(null);
  const practicedMarked = useRef(false);

  const playable = useMemo(() => flat.map((f, i) => (f.midi !== null && f.token ? i : -1)).filter((i) => i >= 0), [flat]);

  // ----- lặp đoạn -----
  const sectionRange = (fi: number | null) => {
    const f = fi != null ? flat[fi] : flat[0];
    if (!f) return null;
    const inSec = flat.filter((x) => x.sectionIndex === f.sectionIndex);
    const sameLine = flat.filter((x) => x.sectionIndex === f.sectionIndex && x.lineIndex === f.lineIndex);
    const useLine = parsed.sections.length === 1 || inSec.length > 48;
    const group = useLine ? sameLine : inSec;
    const first = group[0], last = group[group.length - 1];
    const title = tl(parsed.sections[f.sectionIndex]?.title);
    return { start: first.start, end: last.start + last.beats, label: useLine ? tx('dòng này') : title || tx('đoạn {0}', f.sectionIndex + 1) };
  };
  const loopInfo = p.opts.loop ? sectionRange(focus ?? p.active) : null;
  const toggleLoop = () => {
    if (p.opts.loop) p.setOpts({ loop: null });
    else {
      const r = sectionRange(focus ?? p.active);
      if (r) p.setOpts({ loop: { start: r.start, end: r.end } });
    }
  };

  const markPracticed = () => {
    if (practicedMarked.current) return;
    practicedMarked.current = true;
    void db.songs.update(song.id, { lastPracticedAt: Date.now() });
  };

  const player = {
    ...p,
    toggle: () => {
      if (p.playing) return p.stop();
      if (waitMode) stopWait();
      if (followMode) stopMic();
      markPracticed();
      p.play(p.opts.loop ? undefined : focus ?? undefined);
    },
  };

  // ----- sửa nốt ngay khi nghe: chạm nốt sai trên tab rồi đổi tại chỗ, nhạc vẫn chạy -----
  const [editMode, setEditMode] = useState(false);
  const [karaoke, setKaraoke] = useState(false);
  const [lyricEdit, setLyricEdit] = useState(false);
  const keepPlaying = useRef(false);
  /** chỉ sửa được khi đang xem đúng bản gốc (bản đã dịch sang kèn khác không ứng với văn bản lưu) */
  const canEdit = fit === null && song === original;
  // lịch sử để hoàn tác: nội dung bài và nốt đang chọn trước mỗi lần sửa
  const [history, setHistory] = useState<{ body: string; focus: number | null }[]>([]);
  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    keepPlaying.current = true;
    window.setTimeout(() => { keepPlaying.current = false; }, 1500);
    void db.songs.update(original.id, { body: last.body, updatedAt: Date.now() });
    setHistory((h) => h.slice(0, -1));
    setFocus(last.focus);
  };
  const applyEdit = (edit: NoteEdit, nextFocus?: number | null) => {
    const f = focus != null ? flat[focus] : null;
    if (!f) return;
    const body = editNote(original.body, original.harpKey, harpTypeOf(original), f, edit);
    if (body === null) { toast(tx('Kèn này không có nốt đó')); return; }
    if (body === original.body) return;
    keepPlaying.current = true;
    window.setTimeout(() => { keepPlaying.current = false; }, 1500);
    setHistory((h) => [...h.slice(-49), { body: original.body, focus }]);
    void db.songs.update(original.id, { body, updatedAt: Date.now() });
    if (nextFocus !== undefined) setFocus(nextFocus);
  };
  const stepFocus = (dir: -1 | 1) => {
    if (focus == null) return;
    const k = Math.min(flat.length - 1, Math.max(0, focus + dir));
    setFocus(k);
    if (flat[k]?.midi != null) previewNote(flat[k].midi!, 0.4);
  };

  // ----- lật trang bằng một chạm (khi không phát): chạm nửa dưới sang trang, phần trên lùi trang -----
  const [pageTurn, setPageTurn] = useState(() => { try { return localStorage.getItem(PAGE_TURN_KEY) === '1'; } catch { return false; } });
  const togglePageTurn = () => {
    setPageTurn((v) => {
      try { localStorage.setItem(PAGE_TURN_KEY, v ? '0' : '1'); } catch { /* không lưu được thì thôi */ }
      return !v;
    });
  };
  // ----- tự cuộn theo nhịp khi tự chơi (không phát nhạc): tốc độ theo % tempo bài; dùng cho cả tab và dạng lời + hợp âm -----
  const [autoOn, setAutoOn] = useState(() => { try { return localStorage.getItem(AUTO_SCROLL_KEY) === '1'; } catch { return false; } });
  const [autoPct, setAutoPct] = useState(() => { try { return clampScrollPct(Number(localStorage.getItem(AUTO_SCROLL_PCT_KEY)) || 100); } catch { return 100; } });
  const auto = useAutoScroll('.tab-pager', flat, (song.bpm * autoPct) / 100, '.autoscroll-bar');
  const autoShown = autoOn && !p.playing && !waitMode && !followMode && !editMode;
  const toggleAuto = () => {
    setAutoOn((v) => {
      try { localStorage.setItem(AUTO_SCROLL_KEY, v ? '0' : '1'); } catch { /* không lưu được thì thôi */ }
      return !v;
    });
  };
  const stepAuto = (d: number) => {
    setAutoPct((cur) => {
      const v = clampScrollPct(cur + d);
      try { localStorage.setItem(AUTO_SCROLL_PCT_KEY, String(v)); } catch { /* không lưu được thì thôi */ }
      return v;
    });
  };
  // phát nhạc / chờ nốt / sửa bài / tắt thanh: dừng tự cuộn (khi phát, trang đã tự theo nốt đang vang)
  const { stop: stopAuto } = auto;
  useEffect(() => { if (!autoShown) stopAuto(); }, [autoShown, stopAuto]);

  const onPagerClick = (e: React.MouseEvent) => {
    if (!pageTurn || p.playing || waitMode || followMode || editMode || autoShown) return;
    // chạm tên hợp âm vẫn mở bảng chọn hợp âm
    if ((e.target as HTMLElement).closest('.nt-chord')) return;
    e.stopPropagation();
    e.preventDefault();
    const [top, bottom] = visibleBand();
    const page = Math.max(120, (bottom - top) * 0.85);
    const back = e.clientY < top + (bottom - top) * 0.3;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: back ? -page : page, behavior: reduce ? 'auto' : 'smooth' });
  };

  // bàn phím: số ngón tay phải cho cả bài; ngón chọn tay (lưu theo bài) giữ nguyên, các nốt khác tính theo
  const [fingerEdit, setFingerEdit] = useState(false);
  const showFingers = isKeyboard(harpType) && settings.showFingerNums !== false && !arp && !sheetData;
  const posKey = (e: { sectionIndex: number; lineIndex: number; eventIndex: number }) => `${e.sectionIndex}.${e.lineIndex}.${e.eventIndex}`;
  const manualFingers = useMemo(() => {
    const set = new Set<number>();
    if (original.fingers) flat.forEach((e, i) => { if (original.fingers![posKey(e)] && e.midi !== null) set.add(i); });
    return set;
  }, [flat, original.fingers]);
  const fingerNums = useMemo(() => {
    if (!showFingers) return null;
    const fixed = new Map<number, number>();
    manualFingers.forEach((i) => fixed.set(i, original.fingers![posKey(flat[i])]));
    return rightHandFingering(flat.map((e) => ({ midi: e.midi, beats: e.beats })), fixed);
  }, [showFingers, flat, manualFingers, original.fingers]);
  const cycleFinger = (fi: number) => {
    const e = flat[fi];
    if (!fingerNums || !e || e.midi === null) return;
    const next = ((fingerNums[fi] ?? 0) % 5) + 1;
    void db.songs.update(original.id, { fingers: { ...(original.fingers ?? {}), [posKey(e)]: next }, updatedAt: Date.now() });
    previewNote(e.midi, 0.4);
  };
  const clearFingers = () => { void db.songs.update(original.id, { fingers: undefined, updatedAt: Date.now() }); };

  const onNoteClick = (fi: number) => {
    if (fingerEdit && fingerNums) { cycleFinger(fi); return; }
    if (editMode && !waitMode) {
      setFocus(fi);
      if (flat[fi]?.midi != null) previewNote(flat[fi].midi!, 0.5); // chạm là nghe luôn, kể cả đang phát
      return;
    }
    setFocus(fi);
    if (followMode) {
      // theo dõi lại từ nốt vừa chạm
      const k = playable.indexOf(fi);
      if (k >= 0 && followerRef.current) { followerRef.current.reset(k - 1); setFollowPos(k - 1); setFollowLost(false); }
      return;
    }
    if (waitMode) {
      const k = playable.indexOf(fi);
      // nhảy sang nốt khác: nốt đang chờ không tính điểm
      if (k >= 0) { waitIdxRef.current = k; setWaitIdx(k); scorer.current?.begin(performance.now()); }
      return;
    }
    if (p.playing) p.play(fi);
    else if (flat[fi]?.midi != null) previewNote(flat[fi].midi!, 0.5);
    if (p.opts.loop) {
      const r = sectionRange(fi);
      if (r) p.setOpts({ loop: { start: r.start, end: r.end } });
    }
  };

  // ----- chế độ chờ nốt (micro) + chấm điểm -----
  const waitIdxRef = useRef(0);
  waitIdxRef.current = waitIdx;
  const scorer = useRef<WaitScorer | null>(null);
  const [result, setResult] = useState<{ summary: PracticeSummary; record: PracticeRecord | null; newBest: boolean } | null>(null);

  const stopMic = () => {
    micRef.current?.stop();
    micRef.current = null;
    setWaitMode(false);
    setFollowMode(false);
    followerRef.current = null;
    setHeard(null);
  };

  /** kết thúc lượt tập: tập hết bài thì ghi điểm; dừng giữa chừng mà đã tập kha khá thì vẫn cho xem kết quả */
  const finishWait = async (finished: boolean) => {
    stopMic();
    const sc = scorer.current;
    scorer.current = null;
    if (!sc) return;
    const summary = sc.summary(finished);
    if (!finished && summary.done < 5) return;
    const saved = finished ? await recordPractice(song.id, summary.score).catch(() => null) : null;
    setResult({ summary, record: saved?.rec ?? (await loadPractice(song.id).catch(() => null)), newBest: !!saved?.newBest });
  };
  const stopWait = () => { void finishWait(false); };

  const startWait = async (from?: number) => {
    p.stop();
    if (followMode) stopMic();
    setResult(null);
    const startAt = from ?? (focus != null ? Math.max(0, playable.indexOf(focus)) : 0);
    const sc = new WaitScorer(playable.length - startAt);
    const mic = new MicPitch();
    mic.onReading = (r) => {
      setHeard(r);
      const fi = playable[waitIdxRef.current];
      const target = flat[fi];
      if (!target || target.midi == null || scorer.current !== sc) return;
      if (!sc.feed(r, target.midi, fi, performance.now())) return;
      const next = waitIdxRef.current + 1;
      if (next >= playable.length) void finishWait(true);
      else { waitIdxRef.current = next; setWaitIdx(next); }
    };
    try {
      await mic.start();
      micRef.current = mic;
      markPracticed();
      scorer.current = sc;
      sc.begin(performance.now());
      waitIdxRef.current = startAt;
      setWaitIdx(startAt);
      setWaitMode(true);
    } catch (e) {
      toast((e as Error).name === 'NotAllowedError' ? tx('Cần cho phép dùng micro để luyện chế độ chờ nốt') : (e as Error).message);
    }
  };

  // ----- chế độ Theo dõi (micro, không chấm điểm) -----
  /** đàn trầm (guitar, đàn bầu…): hạ ngưỡng dò xuống dưới nốt thấp nhất của đàn */
  const lowHz = useMemo(() => {
    const layout = harpLayout(song.harpKey, harpType);
    const min = layout.reduce((m, n) => Math.min(m, n.midi), Infinity);
    return Number.isFinite(min) ? Math.min(150, midiToHz(min) * 0.85) : 150;
  }, [song.harpKey, harpType]);
  const startFollow = async () => {
    p.stop();
    if (waitMode) await finishWait(false);
    setResult(null);
    const start = focus != null ? Math.max(0, playable.indexOf(focus)) - 1 : -1;
    const follower = new SongFollower(playable.map((fi) => flat[fi].midi!), start);
    const mic = new MicPitch({ minHz: lowHz });
    let lastPos = start, lastLost = false;
    mic.onReading = (r) => {
      setHeard(r);
      if (followerRef.current !== follower) return;
      follower.feed(r);
      // chỉ vẽ lại khi đổi chỗ, không phải mỗi khung hình
      if (follower.pos !== lastPos) { lastPos = follower.pos; setFollowPos(lastPos); }
      if (follower.lost !== lastLost) { lastLost = follower.lost; setFollowLost(lastLost); }
    };
    try {
      await mic.start();
      micRef.current = mic;
      followerRef.current = follower;
      markPracticed();
      setFollowPos(start);
      setFollowLost(false);
      setFollowMode(true);
    } catch (e) {
      mic.stop();
      toast((e as Error).name === 'NotAllowedError' ? tx('Cần cho phép dùng micro để app nghe bạn chơi') : (e as Error).message);
    }
  };
  useEffect(() => () => micRef.current?.stop(), []);

  useWakeLock(p.playing || waitMode || followMode || auto.running);
  usePracticeTimer('bai-hat', p.playing || waitMode || followMode);

  // đổi kèn đang xem: tab mới, vị trí nốt cũ không còn đúng → dừng phát / chờ nốt (không chấm điểm lượt dở)
  const viewKey = `${song.harpType ?? ''}|${song.harpKey}|${song.body.length}|${fit?.shift ?? ''}`;
  const lastViewKey = useRef(viewKey);
  useEffect(() => {
    if (lastViewKey.current === viewKey) return;
    lastViewKey.current = viewKey;
    // đang sửa nốt tại chỗ: giữ nhạc chạy và nốt đang chọn
    if (keepPlaying.current) { keepPlaying.current = false; return; }
    p.stop();
    scorer.current = null;
    stopMic();
    setFocus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy khi đổi kèn đang xem
  }, [viewKey]);

  const activeIdx = waitMode ? playable[waitIdx] ?? null : followMode ? (followPos >= 0 ? playable[followPos] ?? null : null) : p.active ?? focus;
  const upcoming = useMemo(() => (followMode ? playable.slice(followPos + 1, followPos + 4) : null), [followMode, followPos, playable]);
  const activeToken = activeIdx != null ? flat[activeIdx]?.token : null;

  // nút Theo dõi: cạnh "Tự cuộn" ở hàng tuỳ chọn (đều là cách cho trang tự cuộn); không có ở tab đệm rải / bài lời + hợp âm
  const followBtn = !arp && !sheetData ? (
    <button type="button" className={`chip${followMode ? ' on' : ''}`} aria-pressed={followMode} onClick={() => (followMode ? stopMic() : void startFollow())}>
      <Icon name="mic" size={15} /> {tx('Theo dõi')}
    </button>
  ) : null;

  const toggleFav = () => db.songs.update(song.id, { favorite: !song.favorite });
  const exportSong = () => downloadJson(exportOne(original), `${slugify(original.title)}.harptab.json`);
  // file chữ để đọc / gửi: xuất đúng bản đang xem (kể cả khi đang "Xem cho đàn" khác)
  const exportTxt = () => downloadText(songToText(song), `${slugify(song.title)}.txt`);
  // trình duyệt không cho chép tự động: hiện link để người dùng tự chép
  const [manualCopy, setManualCopy] = useState<{ kind: 'link' | 'tab'; text: string } | null>(null);
  /** Chép tab (chữ, như file .txt) vào bộ nhớ tạm để dán vào tin nhắn / ghi chú; trình duyệt không cho thì hiện ô để tự chép */
  const copyTab = async () => {
    const text = songToText(song);
    try {
      await navigator.clipboard.writeText(text);
      toast(tx('Đã chép tab — dán vào tin nhắn hoặc ghi chú'));
    } catch {
      setManualCopy({ kind: 'tab', text });
    }
  };
  /** In / lưu PDF bằng hộp thoại in của máy; tên bài làm tên file PDF */
  const printSong = () => {
    const prev = document.title;
    const root = document.documentElement;
    const theme = root.getAttribute('data-theme');
    document.title = `${song.title || tx('Bài hát')} – ${harpName(song.harpKey, harpType)}`;
    root.setAttribute('data-theme', 'light'); // in nền trắng kể cả khi đang dùng giao diện tối
    window.addEventListener('afterprint', () => {
      document.title = prev;
      if (theme === null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
    }, { once: true });
    window.print();
  };

  const share = async () => {
    const r = await shareSong(original);
    if (r.status === 'copied') toast(tx('Đã chép link bài — dán vào tin nhắn để gửi'));
    else if (r.status === 'too-long') toast(tx('Bài dài quá để gửi bằng link — dùng nút Xuất file rồi gửi file'));
    else if (r.status === 'failed') setManualCopy({ kind: 'link', text: `${r.text} ${r.url}` });
  };
  // xoá: bấm lần đầu để hỏi lại, bấm lần nữa trong 4 giây mới xoá
  const [confirmDel, setConfirmDel] = useState(false);
  const toolsRef = useScrollHint<HTMLDivElement>();
  // "Cách đọc tab": mặc định thu gọn; mở rồi thì lần sau vẫn mở
  const [helpOpen, setHelpOpenState] = useState(() => { try { return localStorage.getItem(HELP_KEY) === '1'; } catch { return false; } });
  const setHelpOpen = (v: boolean) => { setHelpOpenState(v); try { localStorage.setItem(HELP_KEY, v ? '1' : '0'); } catch { /* chế độ riêng tư */ } };
  const removeSong = async () => {
    if (!confirmDel) { setConfirmDel(true); setTimeout(() => setConfirmDel(false), 4000); return; }
    await deleteSongs([song.id]);
    toast(tx('Đã xoá "{0}"', song.title || tx('bài')));
    nav('/', { replace: true });
  };

  const issues = parsed.issues.filter((i) => i.level === 'error');

  return (
    <div className="page page-song">
      <header className="song-head">
        <Link to="/" state={{ restore: true }} className="icon-btn back" aria-label={tx('Về thư viện')}><Icon name="back" /></Link>
        <KeyPlate k={song.harpKey} type={harpType} size="l" />
        <div className="sh-text">
          <h1>{song.title || tx('Chưa đặt tên')}</h1>
          {song.artist && <p className="muted">{song.artist}</p>}
          <p className="sh-meta">
            <span>{harpName(song.harpKey, harpType)}</span>
            {!chrom && !trem && !rec && song.position && <span>{tx('Vị trí {0}', song.position)}</span>}
            {song.songKey && <span>{tx('Giọng {0}', song.songKey)}</span>}
            <span>{song.timeSig}</span>
            <span>{sheetData ? tx('{0} hợp âm', sheetData.slots.length) : tx('{0} nốt', stats.notes)}</span>
            {stats.bends > 0 && <span className="bend-count">{stats.bends} bend</span>}
            {stats.slides > 0 && <span className="bend-count">{stats.slides} {isTwoRowChromatic(harpType) ? tx('nốt hàng trên') : tx('nốt gạt')}</span>}
            <span className="print-only">{song.bpm} bpm</span>
          </p>
        </div>
        <div className="sh-actions">
          <button type="button" className={`icon-btn${song.favorite ? ' starred' : ''}`} onClick={toggleFav} aria-pressed={song.favorite} aria-label={tx('Yêu thích')}>
            <Icon name="star" filled={song.favorite} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setRekeyOpen(true)} aria-label={tx('Chuyển sang {0} khác', BRAND.noun)}><Icon name="swap" /></button>
          <Link to={`/song/${song.id}/edit`} className="icon-btn" aria-label={tx('Sửa bài')}><Icon name="edit" /></Link>
          {/* việc ít dùng gom vào "⋯" để đầu trang gọn, tab hiện lên sớm hơn */}
          <MoreMenu label={tx('Thêm việc với bài')} items={[
            { icon: 'share', label: tx('Chia sẻ bài'), onSelect: share },
            { icon: 'copy', label: tx('Chép tab'), onSelect: () => void copyTab() },
            { icon: 'print', label: tx('In / lưu PDF'), onSelect: printSong },
            { icon: 'download', label: tx('Xuất file bài'), onSelect: exportSong },
            { icon: 'download', label: tx('Xuất file .txt'), onSelect: exportTxt },
            { icon: 'trash', label: confirmDel ? tx('Bấm lần nữa để xoá') : tx('Xoá bài'), onSelect: removeSong, danger: true, keepOpen: !confirmDel },
          ]} />
          <LangToggle inline />
        </div>
      </header>

      {!sheetData && <ViewAsBar original={original} view={view} fit={fit} choice={choice} onChoice={onChoice} viewed={song} onSaved={(id) => nav(`/song/${id}`)} />}

      {song.notes && <SongNotes text={song.notes} />}
      {issues.length > 0 && (
        <div className="alert error">{tx('Bài có {0} lỗi ký hiệu.', issues.length)} <Link to={`/song/${song.id}/edit`}>{tx('Mở trình sửa')}</Link> {tx('để xem chi tiết.')}</div>
      )}

      {(() => {
        // chú giải cách đọc tab: thu vào "Cách đọc tab" (mở / đóng được, nhớ lựa chọn) để phần tab hiện lên sớm
        const lgText = sheetData ? <span className="lg-text">{tx('Bài lời + hợp âm: bấm Phát để nghe nhạc đệm theo hợp âm, chạm chữ để phát từ đó. Mỗi hợp âm giữ')} {(song.sheetBeats ?? bpb) === bpb ? tx('một ô nhịp') : tx('{0} phách', song.sheetBeats)} {tx('(đổi trong Sửa bài).')}</span> : isDanBau(harpType) ? <span className="lg-text">{tx('Ký hiệu là')} <strong>{tx('điểm bồi')}</strong> {tx('trên dây: ½ = giữa dây, ⅓, ¼… gần ngựa đàn dần; ○ = dây buông.')} <strong>↑2</strong> / <strong>↓1</strong>{tx(': nắn cần cho nốt cao / thấp đi mấy nửa cung. Hình nhỏ dưới mỗi nốt: dây đàn với điểm cần chạm.')}</span> : isTranh(harpType) ? <span className="lg-text">{tx('Số là')} <strong>{tx('dây cần gảy')}</strong> {tx('(dây 1 trầm nhất).')} <strong>↑½</strong> / <strong>↑1</strong>{tx(': tay trái nhấn dây cho cao lên nửa cung / một cung. Hình nhỏ dưới số: các dây của đàn, dây tô màu là dây cần gảy.')}</span> : isOcarina(harpType) ? <span className="lg-text">{tx('Tên nốt kèm thế bấm ocarina: hàng trên tay trái, hàng dưới tay phải, chấm nhỏ là lỗ phụ, ô vuông ở đáy là hai lỗ ngón cái phía sau.')} <strong>●</strong> {tx('bịt,')} <strong>○</strong> {tx('mở.')}</span> : isPianica(harpType) ? <span className="lg-text">{tx('Tên nốt có quãng tám (')}<strong>C4</strong> {tx('= Đô giữa, # thăng, b giáng). Hình nhỏ dưới mỗi nốt: bàn phím cả cây kèn,')} <strong>{tx('phím tô màu')}</strong> {tx('là phím cần bấm.')}</span> : isOrgan(harpType) ? <span className="lg-text">{tx('Tên nốt có quãng tám (')}<strong>C4</strong> {tx('= Đô giữa, # thăng, b giáng), chơi bằng')} <strong>{tx('tay phải')}</strong>{tx('. Hình nhỏ dưới mỗi nốt: 3 quãng tám quanh nốt đó,')} <strong>{tx('phím tô màu')}</strong> {tx('là phím cần bấm. Tay trái bấm hợp âm ghi trên dòng hợp âm.')}</span> : isFretted(harpType) ? <span className="lg-text">{tx('Tab guitar: mỗi nốt là một cột,')} <strong>{tx('dòng trên cùng là dây 1')}</strong> {tx('(dây mảnh nhất), số là')} <strong>{tx('phím cần bấm')}</strong> {tx('(0 = buông). Bật Hợp âm để xem thế bấm hợp âm.')}</span> : isKalimba(harpType) ? <span className="lg-text">{tx('Số 1–7 là Đô–Si theo tông kalimba, chấm trên = lên quãng tám. Hình nhỏ dưới số: phím cần gảy (phím giữa dài nhất là nốt thấp nhất).')}</span> : rec ? <span className="lg-text">{tx('Tên nốt kèm thế bấm:')} <strong>●</strong> {tx('bịt kín,')} <strong>○</strong> {tx('mở,')} <strong>◐</strong> {tx('bịt nửa')} {isRecorder(harpType) ? tx(' (lỗ trên cùng lệch trái là ngón cái)') : tx(' (lỗ 1 gần miệng thổi ở trên cùng)')}</span> : null;
        return (
          <div className="legend">
            {!lgText && <>
        <span className="lg blow">4</span> {tx('thổi')}
        <span className="lg draw">−4</span> {tx('hút')}
        {trem ? null : isTwoRowChromatic(harpType) ? <><span className="lg bend">&lt;</span> {tx('hàng trên (cao nửa cung)')}</> : chrom ? <><span className="lg bend">&lt;</span> {tx('bấm nút gạt')}</> : <><span className="lg bend">′</span> {tx('bend nửa cung')}</>}
            </>}
            {lgText && <span className="lg-text print-only">{lgText}</span>}
            <span className="lg-dur print-only">{tx('Ô dài = giữ lâu hơn (ô thường 1 phách) ·')} <strong>–</strong> {tx('nghỉ')}</span>
            <details className={`legend-help no-print${lgText ? '' : ' tip-only'}`} open={helpOpen} onToggle={(e) => setHelpOpen(e.currentTarget.open)}>
              {/* harmonica: chú giải thổi / hút đã hiện sẵn, chỉ còn mẹo ngắn → nút "?" gọn, nằm cùng hàng */}
              <summary aria-label={lgText ? undefined : tx('Mẹo')} title={lgText ? undefined : tx('Mẹo')}>{lgText ? tx('Cách đọc tab') : null}</summary>
              {lgText}
              {!sheetData && <span className="muted">{tx('Chạm vào nốt để nghe, hoặc chọn chỗ bắt đầu phát.')}</span>}
              {showChords && !(fretted && sheet) && !sheetData && <span className="muted">{tx('Chạm vào tên hợp âm trên nốt để đổi. Viền đậm là hợp âm bạn đã chọn tay.')}</span>}
            </details>
          </div>
        );
      })()}
      {/* tuỳ chọn hiển thị: một hàng, điện thoại thì cuộn ngang (mép mờ báo còn nút) */}
      <div className="view-tools scroll-row no-print" ref={toolsRef}>
        <button type="button" className={`chip${pageTurn ? ' on' : ''}`} aria-pressed={pageTurn} onClick={togglePageTurn}>{tx('Chạm lật trang')}</button>
        <button type="button" className={`chip${autoOn ? ' on' : ''}`} aria-pressed={autoOn} onClick={toggleAuto}>{tx('Tự cuộn')}</button>
        {followBtn}
        {rec && !isFretted(harpType) && !sheetData && (() => {
          // cỡ hình dưới nốt: 60% – 250%, mỗi bước 20%
          const fs = settings.fingerScale ?? 1;
          const setFs = (v: number) => update({ fingerScale: Math.round(Math.min(2.5, Math.max(0.6, v)) * 10) / 10 });
          return (
            <span className="finger-size" role="group" aria-label={tx('Cỡ hình dưới nốt')}>
              <span className="small muted">{tx('Hình dưới nốt')}</span>
              <button type="button" className="icon-btn" onClick={() => setFs(fs - 0.2)} disabled={fs <= 0.6} aria-label={tx('Thu nhỏ hình dưới nốt')}>−</button>
              <output>{Math.round(fs * 100)}%</output>
              <button type="button" className="icon-btn" onClick={() => setFs(fs + 0.2)} disabled={fs >= 2.5} aria-label={tx('Phóng to hình dưới nốt')}>+</button>
            </span>
          );
        })()}
        {isKeyboard(harpType) && !arp && !sheetData && <>
          <button type="button" className={`chip${showFingers ? ' on' : ''}`} aria-pressed={showFingers}
            onClick={() => { update({ showFingerNums: !showFingers }); setFingerEdit(false); }}>{tx('Số ngón')}</button>
          {showFingers && <button type="button" className={`chip${fingerEdit ? ' on' : ''}`} aria-pressed={fingerEdit} onClick={() => setFingerEdit((v) => !v)}>{tx('Sửa ngón')}</button>}
          {showFingers && manualFingers.size > 0 && <button type="button" className="chip" onClick={clearFingers}>{tx('Bỏ {0} ngón chọn tay', manualFingers.size)}</button>}
        </>}
        <button type="button" className={`chip legend-chords${beatPrefs.showChords ? ' on' : ''}`} aria-pressed={beatPrefs.showChords}
          onClick={() => setBeatPrefs({ showChords: !beatPrefs.showChords })}>
          {tx('Hợp âm')}{manualCount > 0 ? (original.source === 'sample' ? tx(' (chuẩn)') : tx(' ({0} chọn tay)', manualCount)) : ''}
        </button>
        {/* guitar / ukulele: bảng lời + hợp âm, đệm rải, capo */}
        {fretted && <>
          {!sheetData && <button type="button" className={`chip${sheet ? ' on' : ''}`} aria-pressed={sheet} onClick={toggleSheet}>{tx('Lời + hợp âm')}</button>}
          {!sheetData && <button type="button" className={`chip${arpOn ? ' on' : ''}`} aria-pressed={arpOn} onClick={toggleArp}>{tx('Đệm rải')}</button>}
          {!sheetData && flat.some((e) => e.lyric) && <button type="button" className="chip" onClick={() => setSheetApply(true)}>{tx('Dán hợp âm')}</button>}
          <label className="capo-field">
            <span>Capo</span>
            <select value={capo} onChange={(e) => setCapo(Number(e.target.value))} aria-label={tx('Kẹp capo ở phím')}>
              <option value={0}>{tx('Không')}</option>
              {Array.from({ length: MAX_CAPO }, (_, i) => <option key={i + 1} value={i + 1}>{tx('Phím {0}', i + 1)}</option>)}
            </select>
          </label>
          {chordSegs && capoHint !== capo && (
            <button type="button" className="chip" onClick={() => setCapo(capoHint)}>
              {capoHint ? tx('Gợi ý: capo {0} cho dễ bấm', capoHint) : tx('Gợi ý: bỏ capo')}
            </button>
          )}
        </>}
      </div>
      {fretted && (sheet || sheetData) && (() => {
        // điệu quạt đúng như nhạc đệm đang đánh (kiểu nhịp đang phát), ô đang đánh sáng theo nhạc
        const style = p.opts.style;
        const accomp = getEffectivePrefs(style).accomp;
        const guitarAccomp = accomp === 'gobo' || accomp === 'strum';
        return (
          <div className="strum-row no-print">
            <span className="strum-hint">{guitarAccomp ? (accomp === 'gobo' ? tx('Gõ bo') : tx('Quạt chả')) : tx('Điệu')} {STYLE_OPTIONS.find((s) => s.value === style)?.label ?? strumHint(style, song.timeSig).name}:</span>
            {guitarAccomp && <StrumStrip style={style} beatsPerBar={bpb} pickupBeats={song.pickupBeats} accomp={accomp} playing={p.playing && !!p.opts.sing} beatAt={p.beatAt} />}
            {!p.opts.sing
              ? <button type="button" className="chip" onClick={() => p.setOpts({ sing: true })}>{tx('🎤 Nghe guitar đệm theo điệu này')}</button>
              : !guitarAccomp && <span className="small muted">{tx('Đang đệm')} {accomp === 'piano' ? 'piano' : tx('ban nhạc')} {tx('— chọn Guitar gõ bo / quạt chả ở thanh phát để xem điệu quạt.')}</span>}
          </div>
        );
      })()}

      {waitMode && (
        <div className="wait-banner" role="status">
          <span>{tx('Chờ bạn thổi:')} <strong className="wb-target">{activeToken ?? '–'}</strong>
            {activeIdx != null && flat[activeIdx]?.midi != null && <span className="muted"> ({midiToName(flat[activeIdx].midi!, settings.noteNames)})</span>}
          </span>
          <span>{tx('Nghe được:')} <strong>{heard ? midiToName(heard.nearest, settings.noteNames) : '…'}</strong>
            {heard && <span className={`cents ${Math.abs(heard.cents) < 20 ? 'ok' : ''}`}>{heard.cents > 0 ? '+' : ''}{Math.round(heard.cents)}¢</span>}
          </span>
          <span className="muted">{waitIdx + 1}/{playable.length}</span>
        </div>
      )}

      {followMode && (
        <div className="wait-banner follow-banner" role="status">
          {followLost
            ? <span>{tx('Đang tìm chỗ bạn chơi…')}</span>
            : <span>{tx('Đang chơi:')} <strong className="wb-target">{activeToken ?? '–'}</strong>
              {activeIdx != null && flat[activeIdx]?.midi != null && <span className="muted"> ({midiToName(flat[activeIdx].midi!, settings.noteNames)})</span>}
            </span>}
          <span>{tx('Nghe được:')} <strong>{heard ? midiToName(heard.nearest, settings.noteNames) : '…'}</strong>
            {heard && <span className={`cents ${Math.abs(heard.cents) < 20 ? 'ok' : ''}`}>{heard.cents > 0 ? '+' : ''}{Math.round(heard.cents)}¢</span>}
          </span>
          <span className="muted">{Math.max(0, followPos + 1)}/{playable.length}</span>
          <span className="small muted fb-hint">{tx('Cứ chơi tự nhiên — chạm nốt nào để theo từ đó.')}</span>
        </div>
      )}

      {followMode && (
        <div className="follow-bar no-print" role="group" aria-label={tx('Theo dõi')}>
          <span className={`fb-mic${heard ? ' hearing' : ''}`} aria-hidden="true"><Icon name="mic" size={18} /></span>
          <span className="fb-text" aria-live="polite">
            <strong>{followLost ? tx('Đang tìm chỗ…') : tx('Đang theo dõi')}</strong>
            <small>{heard ? tx('Nghe: {0}', midiToName(heard.nearest, settings.noteNames)) : tx('Đang nghe…')} · {Math.max(0, followPos + 1)}/{playable.length}</small>
          </span>
          <button type="button" className="icon-btn fb-stop" onClick={stopMic} aria-label={tx('Dừng theo dõi')}><Icon name="stop" size={18} /></button>
        </div>
      )}

      {autoShown && (
        <div className="autoscroll-bar no-print" role="group" aria-label={tx('Tự cuộn')}>
          {/* xếp giống thanh phát bên phải: hàng trên nút nhỏ (tốc độ ↔ Giai điệu), hàng dưới nút chính (Cuộn ↔ ▶) */}
          <div className="as-speed-row">
            <button type="button" className="as-step" onClick={() => stepAuto(-5)} disabled={autoPct <= AUTO_SCROLL_MIN} aria-label={tx('Cuộn chậm hơn')}><Icon name="minus" size={16} /></button>
            <output className="as-speed" aria-live="polite">{autoPct}%<small>{Math.round((song.bpm * autoPct) / 100)} bpm</small></output>
            <button type="button" className="as-step" onClick={() => stepAuto(5)} disabled={autoPct >= AUTO_SCROLL_MAX} aria-label={tx('Cuộn nhanh hơn')}><Icon name="plus" size={16} /></button>
          </div>
          {/* nút có chữ, màu trung tính: không lẫn với nút ▶ tròn màu cam phát nhạc ở góc phải */}
          <button type="button" className={`as-play${auto.running ? ' on' : ''}`} onClick={auto.running ? auto.stop : auto.start}
            aria-label={auto.running ? tx('Dừng tự cuộn') : tx('Bắt đầu tự cuộn')}>
            <Icon name={auto.running ? 'pause' : 'scrollDown'} size={20} /> {auto.running ? tx('Dừng') : tx('Cuộn')}
          </button>
        </div>
      )}
      {autoShown && !auto.running && <p className="small muted no-print page-turn-hint">{tx('Tự cuộn: bấm Cuộn, trang trôi theo nhịp bài (chỉnh nhanh / chậm bằng − +). Chạm hay kéo màn hình là dừng; bấm Cuộn lại để chạy tiếp từ dòng đang xem. Nút ▶ tròn bên phải là phát nhạc.')}</p>}
      {pageTurn && !autoShown && !p.playing && !waitMode && !followMode && !editMode && <p className="small muted no-print page-turn-hint">{tx('Chạm phần dưới màn hình để sang trang, phần trên để lùi trang.')}</p>}
      <div className="tab-pager" onClickCapture={onPagerClick}>
      {sheetData
        ? <SheetView lines={sheetData.lines} slots={sheetData.slots} capo={capo} active={p.active ?? null} onSeek={(i) => p.play(i)} />
        : fretted && sheet && shownSegs
        ? <ChordSheet parsed={parsed} flat={flat} segs={shownSegs} active={activeIdx} onSeek={onNoteClick} />
        : <div className={fingerEdit ? 'fingers-edit' : undefined}><TabView
        fingerNums={fingerNums}
        manualFingers={manualFingers}
        harpType={harpType}
        harpKey={song.harpKey}
        parsed={arp?.parsed ?? parsed}
        flat={flat}
        active={activeIdx}
        upcoming={upcoming}
        selected={editMode && canEdit ? focus : null}
        onNoteClick={onNoteClick}
        showNames={settings.showNoteNames}
        nameStyle={settings.noteNames}
        size={settings.tabSize}
        chords={shownSegs}
        onChordClick={setChordEdit}
      /></div>}
      </div>
      {fingerEdit && fingerNums && <p className="small muted no-print">{tx('Chạm vào nốt để đổi ngón (1 → 2 → … → 5). Ngón bạn chọn ghi đậm và giữ nguyên; app tính lại ngón các nốt quanh đó cho thuận tay.')}</p>}
      {showFingers && !fingerEdit && <p className="small muted no-print">{tx('Số trên mỗi nốt là ngón tay phải: 1 = ngón cái, 2 trỏ, 3 giữa, 4 áp út, 5 út.')}</p>}

      {fretted && shownSegs && <>
        {capo > 0 && <p className="small muted">{tx('Capo phím {0}: bấm các thế dưới đây, nghe ra đúng giọng bài.', capo)}</p>}
        <ChordStrip names={sheetData ? sheetChords(sheetData.lines).map((c) => shapeName(c, capo)) : shownSegs.filter((c) => c.chord.root >= 0).map((c) => c.chord.name)} inst={inst} />
      </>}

      {isOrgan(harpType) && shownSegs && <KeyboardChordStrip names={sheetData ? sheetChords(sheetData.lines) : shownSegs.filter((c) => c.chord.root >= 0).map((c) => c.chord.name)} nameStyle={settings.noteNames} />}

      <div className="below-tab">
        <button type="button" className="btn btn-ghost" onClick={() => setShowDiagram((v) => !v)} aria-expanded={showDiagram}>
          {isFretted(harpType) ? (showDiagram ? tx('Ẩn cần đàn') : tx('Hiện cần đàn')) : showDiagram ? tx('Ẩn sơ đồ {0}', BRAND.noun) : tx('Hiện sơ đồ {0}', BRAND.noun)}
        </button>
      </div>
      {showDiagram && <HarpDiagram harpKey={song.harpKey} harpType={harpType} highlight={activeToken ? [activeToken] : []} nameStyle={settings.noteNames} />}

      <ScanSection songId={song.id} />
      <p className="print-only print-foot">{tx('In từ {0} · {1} · © Trần Thanh Phúc · 0913.65.65.39', BRAND.name, BRAND.host)}</p>

      <PlayerBar
        p={player}
        loopLabel={loopInfo?.label}
        onToggleLoop={toggleLoop}
        autoStyle={autoStyle}
        autoApplied={autoApplied}
        autoInstrument={autoInstrument}
        above={editMode && (canEdit ? (
          <NoteEditor
            note={focus != null ? flat[focus] ?? null : null}
            harpType={harpType}
            harpKey={song.harpKey}
            nameStyle={settings.noteNames}
            playing={p.playing}
            onToken={(token) => { applyEdit({ kind: 'token', token }); if (token) { const n = parseToken(token, original.harpKey, harpTypeOf(original)); if (n) previewNote(n.midi, 0.5); } }}
            onBeats={(beats) => applyEdit({ kind: 'beats', beats })}
            onRemove={() => applyEdit({ kind: 'remove' }, focus != null ? Math.min(focus, flat.length - 2) : null)}
            onDuplicate={() => applyEdit({ kind: 'duplicate' }, focus != null ? focus + 1 : null)}
            onStep={stepFocus}
            canUndo={history.length > 0}
            onUndo={undo}
            onPickPlaying={() => { if (p.active != null) setFocus(p.active); }}
            onHearToken={(t) => { const n = parseToken(t, original.harpKey, harpTypeOf(original)); if (n) previewNote(n.midi, 0.6); }}
            onInsert={(token) => applyEdit({ kind: 'insert', token }, focus != null ? focus + 1 : null)}
            onClose={() => setEditMode(false)}
          />
        ) : (
          <p className="small muted">{tx('Đang xem bản đã đổi sang {0} khác — chọn “Bản gốc” ở trên để sửa nốt.', BRAND.noun)} <button type="button" className="link-btn" onClick={() => setEditMode(false)}>{tx('Đóng')}</button></p>
        ))}
        extra={arp ? (
          <span className="small muted">{tx('Đang xem tab đệm rải — tắt "Đệm rải" để sửa nốt, chờ nốt, karaoke.')}</span>
        ) : sheetData ? (
          // bài lời + hợp âm không có giai điệu: sửa lời và hợp âm trong Sửa bài
          <Link to={`/song/${song.id}/edit`} className="chip"><Icon name="edit" size={15} /> {tx('Sửa lời + hợp âm')}</Link>
        ) : <>
          <button type="button" className={`chip${editMode ? ' on' : ''}`} aria-pressed={editMode} onClick={() => setEditMode((v) => !v)}>
            <Icon name="edit" size={15} /> {tx('Sửa nốt')}
          </button>
          <button type="button" className="chip" onClick={() => (canEdit ? setLyricEdit(true) : toast(tx('Đang xem bản đã đổi sang {0} khác — chọn “Bản gốc” ở trên để sửa lời', BRAND.noun)))}>
            {tx('📝 Sửa lời')}
          </button>
          <button type="button" className={`chip${waitMode ? ' on' : ''}`} aria-pressed={waitMode} onClick={() => (waitMode ? stopWait() : startWait())}>
            <Icon name="mic" size={15} /> {tx('Chờ nốt')}
          </button>
          <button type="button" className="chip" onClick={() => { if (waitMode) stopWait(); if (followMode) stopMic(); setEditMode(false); setKaraoke(true); }}>
            🎤 Karaoke
          </button>
        </>}
      />

      {lyricEdit && (
        <LyricEditor body={original.body} harpKey={original.harpKey} harpType={harpTypeOf(original)}
          onSave={(body) => {
            keepPlaying.current = true;
            window.setTimeout(() => { keepPlaying.current = false; }, 1500);
            setHistory((h) => [...h.slice(-49), { body: original.body, focus }]);
            void db.songs.update(original.id, { body, updatedAt: Date.now() });
            toast(tx('Đã lưu lời'));
          }}
          onClose={() => setLyricEdit(false)} />
      )}

      {karaoke && (
        <Suspense fallback={null}>
          <KaraokeView song={song} original={original} flat={flat} p={player} chordSegs={chordSegs} onClose={() => setKaraoke(false)} />
        </Suspense>
      )}

      {sheetApply && <SheetApplyDialog onApply={applySheet} onClose={() => setSheetApply(false)} />}

      {chordEdit && (
        <ChordPicker
          seg={chordEdit}
          tonality={capo ? { tonic: (((tonality.tonic - capo) % 12) + 12) % 12, minor: tonality.minor } : tonality}
          where={chordWhere(chordEdit)}
          onPick={(name) => pickChord(chordEdit, name)}
          onClose={() => setChordEdit(null)}
        />
      )}

      {manualCopy && <ManualCopyDialog {...manualCopy} onClose={() => setManualCopy(null)} />}

      {result && (
        <PracticeResult
          summary={result.summary}
          record={result.record}
          newBest={result.newBest}
          weak={result.summary.weak.map((w) => ({ index: w.index, token: flat[w.index]?.token ?? '?', lyric: flat[w.index]?.lyric, misses: w.misses }))}
          onRetry={() => { setResult(null); void startWait(0); }}
          onPick={(fi) => { setResult(null); setFocus(fi); void startWait(Math.max(0, playable.indexOf(fi))); }}
          onClose={() => setResult(null)}
        />
      )}

      {rekeyOpen && (
        <RekeyDialog
          song={original}
          onClose={() => setRekeyOpen(false)}
          onDone={(id) => { setRekeyOpen(false); if (id !== song.id) nav(`/song/${id}`); }}
        />
      )}
    </div>
  );
}

function RekeyDialog({ song, onClose, onDone }: { song: Song; onClose: () => void; onDone: (id: string) => void }) {
  const { toast } = useAppState();
  const fromType = harpTypeOf(song);
  const [toType, setToType] = useState<HarpType>(fromType);
  const [target0, setTarget] = useState<HarpKey>(song.harpKey === 'C' ? 'G' : 'C');
  // sáo dọc chỉ có một tông
  const target = isFixedKey(toType) ? recorderKey(toType) : target0;
  const [mode, setMode] = useState<'octave' | 'any'>('any');
  const preview = useMemo(() => rekeyBody(song.body, song.harpKey, target, mode, fromType, toType), [song, target, mode, fromType, toType]);
  const toName = harpName(target, toType).replace(/^Kèn/, 'kèn');
  const typeFields = { harpType: toType === 'diatonic' ? undefined : toType, position: toType === 'diatonic' ? song.position : 1 as const };
  const s = preview.fit.stats;
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialogRef.current?.showModal?.(); }, []);

  const apply = async (asNew: boolean) => {
    const now = Date.now();
    const shiftNote = preview.fit.shift % 12 !== 0 ? tx(' Đã dịch giọng {0}{1} nửa cung.', preview.fit.shift > 0 ? '+' : '', preview.fit.shift) : '';
    if (asNew) {
      const id = newId();
      await db.songs.put({ ...song, ...typeFields, id, title: `${song.title} (${toName})`, harpKey: target, body: preview.body, songKey: undefined, chords: transposeChords(song.chords, preview.fit.shift), source: 'user', createdAt: now, updatedAt: now, favorite: false });
      toast(tx('Đã tạo bản cho {0}.{1}', toName, shiftNote));
      onDone(id);
    } else {
      await db.songs.update(song.id, { ...typeFields, harpKey: target, body: preview.body, songKey: mode === 'octave' ? song.songKey : undefined, chords: transposeChords(song.chords, preview.fit.shift), updatedAt: now });
      toast(tx('Đã chuyển sang {0}.{1}', toName, shiftNote));
      onDone(song.id);
    }
  };

  return (
    <dialog ref={dialogRef} className="sheet" onClose={onClose} aria-labelledby="rekey-title">
      <h2 id="rekey-title">{tx('Chuyển sang {0} khác', BRAND.noun)}</h2>
      <label className="field">
        <span className="field-label">{tx('Loại {0}', BRAND.noun)}</span>
        <select value={toType} onChange={(e) => setToType(e.target.value as HarpType)}>
          {SHOWN_HARP_TYPES.map((t) => <option key={t} value={t}>{HARP_TYPE_LABEL[t]}</option>)}
        </select>
      </label>
      {!isFixedKey(toType) && <label className="field">
        <span className="field-label">{tx('Kèn bạn có')}</span>
        <select value={target} onChange={(e) => setTarget(e.target.value as HarpKey)}>
          {HARP_KEYS.map((k) => <option key={k} value={k}>{tx('Kèn {0}', harpKeyLabel(k, toType))}</option>)}
        </select>
      </label>}
      <fieldset className="radio-group">
        <legend className="field-label">{tx('Cách chuyển')}</legend>
        <label><input type="radio" checked={mode === 'any'} onChange={() => setMode('any')} /> {tx('Dịch giọng cho dễ thổi nhất')} <span className="muted">{tx('(giai điệu giữ nguyên, cao độ thay đổi)')}</span></label>
        <label><input type="radio" checked={mode === 'octave'} onChange={() => setMode('octave')} /> {tx('Giữ đúng giọng gốc')} <span className="muted">{tx('(để chơi cùng bản thu')}{isRecorder(toType) ? tx(', nốt ngoài tầm sáo sẽ thiếu') : isTremolo(toType) ? tx(', nốt thăng giáng không có trên kèn tremolo') : isTwoRowChromatic(toType) ? tx(', có thể phải đổi sang hàng trên nhiều hơn') : isChromatic(toType) ? tx(', có thể phải bấm gạt nhiều hơn') : tx(', có thể phải bend')})</span></label>
      </fieldset>
      <p className="rekey-stats">
        {isTremolo(toType) || isFingered(toType)
          ? <><strong>{s.natural}</strong> {tx('nốt chơi được')}</>
          : isChromatic(toType)
          ? <><strong>{s.natural}</strong> {tx('nốt thường,')} <strong>{s.slides}</strong> {tx('nốt')} {isTwoRowChromatic(toType) ? tx('hàng trên') : tx('bấm gạt')}</>
          : <><strong>{s.natural}</strong> {tx('nốt thường,')} <strong>{s.bends}</strong> {tx('nốt bend,')} <strong>{s.overblows}</strong> overblow</>}
        {s.unplayable > 0 && <>, <strong className="danger">{s.unplayable}</strong> {tx('nốt không chơi được (sẽ thành dấu nghỉ)')}</>}
      </p>
      <div className="row gap end">
        <button type="button" className="btn btn-ghost" onClick={() => dialogRef.current?.close()}>{tx('Huỷ')}</button>
        <button type="button" className="btn btn-ghost" onClick={() => apply(true)}>{tx('Lưu thành bài mới')}</button>
        <button type="button" className="btn btn-primary" onClick={() => apply(false)}>{tx('Chuyển bài này')}</button>
      </div>
    </dialog>
  );
}

/** Ảnh khuông nhạc đã quét của bài (nếu có): xem lại số lỗ trên từng nốt, mở lại để sửa */
function ScanSection({ songId }: { songId: string }) {
  const scan = useLiveQuery(() => db.scans.get(songId), [songId]);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  if (!scan) return null;
  return (
    <details className="scan-saved" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>{tx('Bản nhạc gốc (ảnh đã quét{0})', scan.pages.length > 1 ? `, ${scan.pages.length} trang` : '')}</summary>
      {open && <ScanPages scan={scan} zoom={zoom} setZoom={setZoom} songId={songId} />}
    </details>
  );
}

function ScanPages({ scan, zoom, setZoom, songId }: { scan: SongScan; zoom: number; setZoom: (z: number) => void; songId: string }) {
  const urls = useMemo(() => scan.pages.map((p) => URL.createObjectURL(p.image)), [scan]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return (
    <div className="scan-saved-body">
      <div className="row between center wrap gap">
        <p className="small muted">{IS_HARMONICA_APP ? <>{tx('Số trên nốt là lỗ kèn lúc quét:')} <span className="tok-blow">{tx('cam = thổi')}</span>, <span className="tok-draw">{tx('xanh = hút')}</span>.</> : <>{tx('Chữ trên nốt là cách chơi nốt đó trên {0} lúc quét.', BRAND.noun)}</>}</p>
        <div className="row gap wrap">
          <div className="segmented" role="group" aria-label={tx('Phóng to ảnh')}>
            {[1, 2, 3].map((z) => <button key={z} type="button" className={zoom === z ? 'on' : ''} aria-pressed={zoom === z} onClick={() => setZoom(z)}>{z}×</button>)}
          </div>
          <Link to={`/ai?scan=${songId}`} className="btn btn-ghost"><Icon name="edit" size={18} /> {tx('Sửa nốt trên ảnh')}</Link>
        </div>
      </div>
      {scan.pages.map((p, i) => (
        <ScanPageView key={i} image={{ url: urls[i], width: p.width, height: p.height }} staves={p.staves} notes={p.notes}
          tokenOf={(id) => scan.tokens[id]} zoom={zoom} label={`Trang ${i + 1}`} />
      ))}
    </div>
  );
}

/** Trình duyệt không cho chép tự động: hiện nội dung để người dùng tự chọn và chép */
function ManualCopyDialog({ kind, text, onClose }: { kind: 'link' | 'tab'; text: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.showModal?.(); area.current?.select(); }, []);
  return (
    <dialog ref={ref} className="sheet" onClose={onClose} aria-labelledby="share-title">
      <h2 id="share-title">{kind === 'tab' ? tx('Chép tab') : tx('Chép link bài')}</h2>
      <p className="muted small">{kind === 'tab'
        ? tx('Máy này không cho chép tự động. Chọn hết nội dung dưới đây, chép rồi dán vào tin nhắn hoặc ghi chú.')
        : tx('Máy này không mở được menu chia sẻ. Chọn hết nội dung dưới đây, chép rồi dán vào tin nhắn. Người nhận bấm link là mở được bài.')}</p>
      <textarea ref={area} readOnly rows={kind === 'tab' ? 12 : 4} value={text} onFocus={(e) => e.currentTarget.select()} aria-label={kind === 'tab' ? tx('Tab') : tx('Link bài')} />
      <div className="row gap end">
        <button type="button" className="btn btn-primary" onClick={() => ref.current?.close()}>{tx('Xong')}</button>
      </div>
    </dialog>
  );
}

/** Chọn kèn để xem bài: tab được xếp lại ngay, bài gốc giữ nguyên */
function ViewAsBar({ original, viewed, view, fit, choice, onChoice, onSaved }: {
  original: Song;
  viewed: Song;
  view: ViewAs | null;
  fit: TabFit | null;
  choice: ViewChoice;
  onChoice: (c: ViewChoice) => void;
  onSaved: (id: string) => void;
}) {
  const { toast } = useAppState();
  const origType = harpTypeOf(original);
  const manual = typeof choice === 'object';
  const active = !!view && !isOriginal(original, view);
  const type = view?.type ?? origType;
  const key = view?.key ?? original.harpKey;
  const mode = manual ? choice.mode : 'any';
  const set = (p: Partial<ViewAs>) => onChoice({ type, key, mode, ...p });
  const shift = fit ? fit.shift % 12 : 0;
  const missing = fit?.stats.unplayable ?? 0;
  const nameOf = (s: Song) => harpName(s.harpKey, harpTypeOf(s)).replace(/^Kèn/, 'kèn');
  // kỹ thuật khó mà kèn đang xem đòi hỏi
  const techBits = (st: TabFit['stats'], t: HarpType = type) => [
    st.overblows && tx('{0} nốt overblow', st.overblows),
    st.bends && tx('{0} nốt bend', st.bends),
    st.slides && `${st.slides} ${isTwoRowChromatic(t) ? tx('nốt hàng trên') : tx('nốt bấm gạt')}`,
  ].filter(Boolean).join(', ');
  const hardBits = fit ? techBits(fit.stats) : '';
  const origBits = choice === 'auto' && active ? techBits(bestHarp(original).originalFit.stats, origType) : '';

  const saveCopy = async () => {
    const now = Date.now();
    const id = newId();
    const name = nameOf(viewed);
    await db.songs.put({ ...viewed, id, title: `${original.title} (${name})`, source: 'user', favorite: false, createdAt: now, updatedAt: now, lastPracticedAt: undefined });
    toast(tx('Đã lưu bản cho {0}', name));
    onSaved(id);
  };

  return (
    // đang xem bản gốc: thu thành một dòng (nhãn + ô chọn) cho tab hiện lên sớm
    <section className={`viewas${active ? ' on' : ''}${!active && !manual ? ' compact' : ''}`} aria-label={tx('Xem bài cho {0} khác', BRAND.noun)}>
      <div className="row gap wrap center">
        <label className="field viewas-field">
          <span className="field-label">{tx('Xem cho {0}', BRAND.noun)}</span>
          <select value={manual ? choice.type : choice} onChange={(e) => {
            const v = e.target.value;
            if (v === 'auto' || v === 'original') onChoice(v);
            else onChoice({ type: v as HarpType, key: isFixedKey(v as HarpType) ? recorderKey(v as HarpType) : key, mode: 'any' });
          }}>
            <option value="auto">{tx('✨ Tự chọn hợp nhất')}</option>
            <option value="original">{tx('Bản gốc ({0})', harpName(original.harpKey, origType).replace(/^Kèn /, ''))}</option>
            {SHOWN_HARP_TYPES.map((t) => <option key={t} value={t}>{HARP_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        {manual && !isFixedKey(type) && (
          <label className="field viewas-field">
            <span className="field-label">{isKalimba(type) ? tx('Tông kalimba') : isSaoTruc(type) ? tx('Tông sáo') : tx('Tông {0}||nhạc cụ', BRAND.noun)}</span>
            <select value={key} onChange={(e) => set({ key: e.target.value as HarpKey })}>
              {HARP_KEYS.map((k) => <option key={k} value={k}>{isKalimba(type) ? `Kalimba ${k}` : isSaoTruc(type) ? tx('Sáo {0}', k) : isTranh(type) || isDanBau(type) ? tx('Đàn {0}', k) : tx('Kèn {0}', harpKeyLabel(k, type))}</option>)}
            </select>
          </label>
        )}
        {manual && active && (
          <div className="segmented" role="radiogroup" aria-label={tx('Cách xếp tab')}>
            <button type="button" role="radio" aria-checked={mode === 'any'} className={mode === 'any' ? 'on' : ''} onClick={() => set({ mode: 'any' })}>{tx('Dễ {0} nhất', BRAND.verb)}</button>
            <button type="button" role="radio" aria-checked={mode === 'octave'} className={mode === 'octave' ? 'on' : ''} onClick={() => set({ mode: 'octave' })}>{tx('Giữ giọng gốc')}</button>
          </div>
        )}
      </div>
      {choice !== 'original' && (active || manual) && (
        <p className="small muted viewas-status">
          {!active
            ? (choice === 'auto' ? tx('Bản gốc ({0}) đã là {1} dễ chơi nhất cho bài này.', nameOf(original), BRAND.noun) : tx('Đang xem bản gốc — bài viết sẵn cho {0} này.', BRAND.noun))
            : <>
              {choice === 'auto' ? <>{tx('Tự chọn')} <strong>{nameOf(viewed)}</strong>{tx(', giữ đúng giọng bài')}{origBits ? tx(' (bản gốc {0} cần {1})', nameOf(original), origBits) : ''}</> : <>{tx('Tab xếp lại cho {0}', nameOf(viewed))}</>}
              {tx(', bài gốc không đổi')}
              {shift !== 0 && <> {tx('· đã dịch giọng {0}{1} nửa cung', fit!.shift > 0 ? '+' : '', fit!.shift)}</>}
              {missing > 0 && <> · <strong className="danger">{tx('{0} nốt', missing)}</strong> {tx('không có trên {0} này (thành dấu nghỉ)', BRAND.noun)}</>}
              {hardBits && <> {tx('· cần {0}', hardBits)}</>}
              {manual && mode === 'octave' && (missing > 0 || (fit?.stats.overblows ?? 0) > 0 || (fit?.stats.bends ?? 0) > 0) && tx(' — thử "Dễ thổi nhất"')}
              {'. '}
              <button type="button" className="link-btn" onClick={saveCopy}>{tx('Lưu thành bài mới')}</button>
            </>}
        </p>
      )}
    </section>
  );
}
