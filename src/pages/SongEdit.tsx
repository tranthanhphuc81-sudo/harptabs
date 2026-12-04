import { FretboardChart } from '../components/Fretboard';
import { PianoChart } from '../components/Keyboard';
import { TranhChart } from '../components/Tranh';
import { BauChart } from '../components/DanBau';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fixGarbled, VN_ENCODINGS } from '../lib/vnEncoding';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { blankSong, db, deleteSongs } from '../lib/db';
import { HarpKey, HarpType, harpTypeOf, holeCount, harpLayout, fingeringKey, isChromatic, isDanBau, isFingered, isFixedKey, isFretted, isKalimba, isPianica, isKeyboard, isTranh, isSaoTruc, isTremolo, isTwoRowChromatic, fixedDir, midiToName, normalizeKey, parseToken, recorderKey, songTonality } from '../lib/harp';
import { flatten, parseTab } from '../lib/tabText';
import { beatsPerBar, Song } from '../lib/types';
import { STYLE_OPTIONS, BeatStyle } from '../audio/patterns';
import { suggestStyle } from '../audio/suggest';
import { HarpTypeSelect, KeySelect } from '../components/KeySelect';
import { TabView, TokenText } from '../components/TabView';
import { Icon } from '../components/Icon';
import { MiniPlay } from '../components/PlayerBar';
import { usePlayer } from '../components/usePlayer';
import { previewNote } from '../audio/engine';
import { useAppState } from '../state';
import { clearDraft, loadDraft, saveDraft, SongDraft } from '../lib/drafts';
import { LOCALE, t as tx } from '../lib/i18n';
import { rekeyBody } from '../lib/converter';
import { BRAND } from '../appConfig';

const DRAFT_DELAY = 400;

export default function SongEdit() {
  const { id } = useParams();
  const [song, setSong] = useState<Song | null>(null);
  const [draft, setDraft] = useState<SongDraft | null>(null);
  const { settings } = useAppState();

  useEffect(() => {
    let alive = true;
    (async () => {
      const d = await loadDraft(id).catch(() => null);
      const s = id
        ? await db.songs.get(id)
        : blankSong({ harpKey: settings.defaultHarpKey, harpType: settings.defaultHarpType === 'diatonic' ? undefined : settings.defaultHarpType });
      if (!alive) return;
      setSong(s ?? null);
      setDraft(d);
    })();
    return () => { alive = false; };
  }, [id, settings.defaultHarpKey, settings.defaultHarpType]);

  if (!song) return <div className="page"><p className="muted">{tx('Đang tải…')}</p></div>;
  return <Editor key={song.id} initial={song} isNew={!id} draft={draft} />;
}

function Editor({ initial, isNew, draft }: { initial: Song; isNew: boolean; draft: SongDraft | null }) {
  const [s, setS] = useState<Song>(initial);
  const [draw, setDraw] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [tagText, setTagText] = useState(initial.tags.join(', '));
  /** bản nháp lần trước chưa lưu: hỏi người dùng có mở lại không */
  const [pendingDraft, setPendingDraft] = useState<SongDraft | null>(draft);
  const draftId = isNew ? undefined : initial.id;
  const taRef = useRef<HTMLTextAreaElement>(null);
  const nav = useNavigate();
  const { settings, toast } = useAppState();

  const harpType = harpTypeOf(s);
  const chrom = isChromatic(harpType);
  const trem = isTremolo(harpType);
  const twoRow = isTwoRowChromatic(harpType);
  const rec = isFingered(harpType);
  const recNotes = rec ? harpLayout(fingeringKey(harpType, s.harpKey), harpType) : [];
  const holes = Array.from({ length: holeCount(harpType) }, (_, i) => i + 1);
  // ví dụ trong ô tab trống: câu "Happy birthday" ghi theo đúng loại nhạc cụ đang chọn
  const placeholder = useMemo(() => {
    const ex = '6 6 -6 6 7 -7:2';
    const notes = harpType === 'diatonic' ? ex : rekeyBody(ex, 'C', s.harpKey, 'any', 'diatonic', harpType).body.trim();
    return [tx('# Đoạn 1'), notes, 'Hap-py birth-day to you'].join('\n');
  }, [harpType, s.harpKey]);
  const parsed = useMemo(() => parseTab(s.body, s.harpKey, harpType), [s.body, s.harpKey, harpType]);
  const flat = useMemo(() => flatten(parsed), [parsed]);
  const preview = usePlayer(flat, {
    bpm: s.bpm, tempoScale: 1, beatsPerBar: beatsPerBar(s.timeSig), pickupBeats: s.pickupBeats,
    style: s.style, melody: true, beat: true, click: false, countIn: false,
    songKey: s.songKey || songTonality(s.harpKey, s.position, harpType),
  });

  const set = <K extends keyof Song>(k: K, v: Song[K]) => setS((prev) => ({ ...prev, [k]: v }));

  // tự lưu nháp mỗi khi sửa: tắt app, tải lại trang hay cập nhật bản mới đều không mất
  const initialSnap = useRef(JSON.stringify({ s: initial, tagText: initial.tags.join(', ') }));
  const latest = useRef<SongDraft | null>(null);
  useEffect(() => {
    const dirty = JSON.stringify({ s, tagText }) !== initialSnap.current;
    latest.current = dirty ? { song: s, tagText, savedAt: Date.now(), baseUpdatedAt: isNew ? undefined : initial.updatedAt } : null;
    const t = window.setTimeout(() => {
      if (latest.current) void saveDraft(draftId, latest.current).catch(() => {});
      else if (!pendingDraft) void clearDraft(draftId).catch(() => {});
    }, DRAFT_DELAY);
    return () => window.clearTimeout(t);
  }, [s, tagText, isNew, initial.updatedAt, draftId, pendingDraft]);
  useEffect(() => {
    const flush = () => { if (latest.current) void saveDraft(draftId, latest.current).catch(() => {}); };
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, [draftId]);

  const restoreDraft = () => {
    if (!pendingDraft) return;
    setS({ ...pendingDraft.song, id: initial.id });
    setTagText(pendingDraft.tagText);
    setPendingDraft(null);
  };
  const discardDraft = () => {
    setPendingDraft(null);
    if (!latest.current) void clearDraft(draftId);
  };

  const insert = (text: string) => {
    const ta = taRef.current;
    if (!ta) return;
    const { selectionStart: a, selectionEnd: b, value } = ta;
    const before = value.slice(0, a);
    const needSpace = before && !/[\s]$/.test(before) && text !== '\n' && !text.startsWith(':') && !text.startsWith("'") && !text.startsWith('<');
    const ins = (needSpace ? ' ' : '') + text;
    const next = before + ins + value.slice(b);
    set('body', next);
    requestAnimationFrame(() => {
      ta.focus();
      ta.selectionStart = ta.selectionEnd = a + ins.length;
    });
  };

  // nghe thử nốt trước khi thêm vào tab: chạm lỗ chỉ chọn + phát tiếng, bấm "Thêm" mới ghi vào
  const [hearFirst, setHearFirst] = useState(() => { try { return localStorage.getItem('harptabs.hearFirst') !== '0'; } catch { return true; } });
  const toggleHearFirst = () => {
    setHearFirst(!hearFirst);
    setPend(null);
    try { localStorage.setItem('harptabs.hearFirst', hearFirst ? '0' : '1'); } catch { /* không lưu được thì thôi */ }
  };
  const [pend, setPend] = useState<{ token: string; dur: string } | null>(null);
  const pendNote = pend ? parseToken(pend.token, s.harpKey, harpType) : null;
  const hear = (token: string) => { const n = parseToken(token, s.harpKey, harpType); if (n) previewNote(n.midi, 0.6); };
  const stage = (token: string, dur = pend?.dur ?? '') => { setPend({ token, dur }); hear(token); };
  const pickHole = (token: string) => (hearFirst ? stage(token, '') : (hear(token), insert(token)));
  const addPending = () => {
    if (!pend || !pendNote) return;
    insert(pend.token + pend.dur);
    setPend(null);
  };
  /** bend ′ / nút gạt: đổi nốt đang chọn khi nghe trước, không thì chèn ngay */
  const pickMod = (mod: string) => {
    if (!hearFirst || !pend) return insert(mod);
    if ((mod === '+' || mod === '-') && /^b\d/.test(pend.token)) {
      // đàn bầu: nắn thêm / bớt nửa cung (−2 … +3)
      const m = /^(b\d)(?:([+-])(\d))?$/.exec(pend.token);
      if (!m) return;
      const cur = m[2] ? (m[2] === '+' ? 1 : -1) * Number(m[3]) : 0;
      const k = Math.max(-2, Math.min(3, cur + (mod === '+' ? 1 : -1)));
      stage(m[1] + (k > 0 ? `+${k}` : k < 0 ? `-${-k}` : ''));
    } else if (mod === '^') {
      // đàn tranh: bấm lần lượt nhấn nửa cung → một cung → bỏ nhấn
      const m = /^(.*?)(\^*)$/.exec(pend.token)!;
      stage(m[1] + '^'.repeat((m[2].length + 1) % 3));
    } else if (mod === "'") {
      const m = /^(.*?)('*)$/.exec(pend.token)!;
      stage(m[2].length >= 2 ? m[1] : pend.token + "'");
    } else stage(pend.token.endsWith(mod) ? pend.token.slice(0, -mod.length) : pend.token + mod);
  };
  const pickDur = (d: string) => {
    if (!hearFirst || !pend) return insert(d);
    setPend({ ...pend, dur: pend.dur === d ? '' : d });
  };

  // lời / tên bị vỡ dấu (bài MIDI nhập trước khi app đọc được VNI / TCVN3): gợi ý sửa một lần bấm
  const garbled = useMemo(() => fixGarbled(s.body, s.title, s.artist ?? ''), [s.body, s.title, s.artist]);
  const garbledSample = useMemo(() => {
    if (!garbled) return null;
    const w = `${s.title} ${s.body}`.split(/\s+/).find((x) => /[\u0080-\u00ff]/.test(x) && garbled.fix(x) !== x);
    return w ? { from: w, to: garbled.fix(w) } : null;
  }, [garbled, s.title, s.body]);
  const fixFont = () => {
    if (!garbled) return;
    setS((prev) => ({ ...prev, body: garbled.fix(prev.body), title: garbled.fix(prev.title), artist: prev.artist && garbled.fix(prev.artist) }));
    toast(tx('Đã sửa lỗi font — xem lại rồi bấm Lưu bài'));
  };

  const errors = parsed.issues.filter((i) => i.level === 'error');
  const warnings = parsed.issues.filter((i) => i.level === 'warning');

  const save = async () => {
    if (!s.title.trim()) { toast(tx('Hãy đặt tên bài')); return; }
    const tags = tagText.split(',').map((t) => t.trim()).filter(Boolean);
    const rec: Song = { ...s, title: s.title.trim(), tags, updatedAt: Date.now() };
    await db.songs.put(rec);
    latest.current = null;
    await clearDraft(draftId).catch(() => {});
    toast(errors.length ? tx('Đã lưu (còn {0} lỗi ký hiệu)', errors.length) : tx('Đã lưu'));
    nav(`/song/${rec.id}`, { replace: true });
  };

  const remove = async () => {
    if (!confirmDel) { setConfirmDel(true); setTimeout(() => setConfirmDel(false), 4000); return; }
    latest.current = null;
    await deleteSongs([s.id]);
    await clearDraft(draftId).catch(() => {});
    toast(tx('Đã xoá bài'));
    nav('/', { replace: true });
  };

  return (
    <div className="page page-edit">
      <header className="page-head">
        <div className="row gap center">
          <Link to={isNew ? '/' : `/song/${s.id}`} className="icon-btn" aria-label={tx('Quay lại')}><Icon name="back" /></Link>
          <h1>{isNew ? tx('Thêm bài') : tx('Sửa bài')}</h1>
        </div>
        <div className="head-actions">
          {!isNew && (
            <button type="button" className={`btn ${confirmDel ? 'btn-danger' : 'btn-ghost'}`} onClick={remove}>
              <Icon name="trash" size={18} /> {confirmDel ? tx('Bấm lần nữa để xoá') : tx('Xoá')}
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={save}><Icon name="check" size={18} /> {tx('Lưu bài')}</button>
        </div>
      </header>

      {pendingDraft && (
        <div className="notice" role="status">
          <span>
            {tx('Có bản')} {isNew ? tx('soạn') : tx('sửa')} {tx('dở chưa lưu')}{pendingDraft.song.title ? <> {tx('của')} <strong>{pendingDraft.song.title}</strong></> : ''} {tx('lúc')} {new Date(pendingDraft.savedAt).toLocaleString(LOCALE, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}.
            {!isNew && pendingDraft.baseUpdatedAt !== initial.updatedAt && tx(' Bài đã được lưu lại sau đó, mở bản nháp sẽ thay nội dung hiện tại.')}
          </span>
          <span className="row gap">
            <button type="button" className="btn btn-primary btn-sm" onClick={restoreDraft}>{tx('Mở lại')}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={discardDraft}>{tx('Bỏ')}</button>
          </span>
        </div>
      )}

      {garbled && (
        <div className="notice" role="status">
          <span>
            {tx('Lời / tên bài có vẻ bị lỗi font chữ Việt (bảng mã')} {VN_ENCODINGS.find((e) => e.value === garbled.enc)?.label ?? garbled.enc})
            {garbledSample && <>{tx(', ví dụ “{0}” → “', garbledSample.from)}<strong>{garbledSample.to}</strong>”</>}.
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={fixFont}>{tx('Sửa lỗi font')}</button>
        </div>
      )}

      <div className="edit-grid">
        <div className="edit-meta">
          <label className="field wide">
            <span className="field-label">{tx('Tên bài')}</span>
            <input value={s.title} onChange={(e) => set('title', e.target.value)} placeholder={tx('Ví dụ: Amazing Grace')} />
          </label>
          <label className="field wide">
            <span className="field-label">{tx('Tác giả / ca sĩ')}</span>
            <input value={s.artist ?? ''} onChange={(e) => set('artist', e.target.value || undefined)} />
          </label>
          <HarpTypeSelect value={harpType} onChange={(t: HarpType) => setS((prev) => ({ ...prev, harpType: t === 'diatonic' ? undefined : t, position: t === 'diatonic' ? prev.position : 1, ...(isFixedKey(t) ? { harpKey: recorderKey(t) } : {}) }))} />
          <KeySelect value={s.harpKey} onChange={(k) => set('harpKey', k as HarpKey)} harpType={harpType} />
          {!chrom && !trem && !rec && (
            <label className="field">
              <span className="field-label">{tx('Vị trí')}</span>
              <select value={s.position ?? 1} onChange={(e) => set('position', Number(e.target.value) as 1 | 2 | 3)}>
                <option value={1}>{tx('1 (thẳng)')}</option>
                <option value={2}>2 (cross harp)</option>
                <option value={3}>3 (slant)</option>
              </select>
            </label>
          )}
          <label className="field">
            <span className="field-label">{tx('Giọng bài')}</span>
            <input value={s.songKey ?? ''} onChange={(e) => set('songKey', e.target.value || undefined)} placeholder="C, Am…"
              onBlur={(e) => { const k = normalizeKey(e.target.value); if (k) set('songKey', k); }} />
          </label>
          <label className="field">
            <span className="field-label">Tempo (bpm)</span>
            <input type="number" min={30} max={260} value={s.bpm} onChange={(e) => set('bpm', Math.min(260, Math.max(30, Number(e.target.value) || 90)))} />
          </label>
          <label className="field">
            <span className="field-label">{tx('Nhịp')}</span>
            <select value={s.timeSig} onChange={(e) => set('timeSig', e.target.value)}>
              {['2/4', '3/4', '4/4', '6/8'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">{tx('Phách lấy đà')}</span>
            <input type="number" min={0} max={8} step={0.5} value={s.pickupBeats} onChange={(e) => set('pickupBeats', Math.max(0, Number(e.target.value) || 0))} />
          </label>
          <label className="field">
            <span className="field-label">{tx('Độ khó')}</span>
            <select value={s.difficulty} onChange={(e) => set('difficulty', Number(e.target.value) as 1 | 2 | 3)}>
              <option value={1}>{tx('Dễ')}</option><option value={2}>{tx('Vừa')}</option><option value={3}>{tx('Khó')}</option>
            </select>
          </label>
          <div className="field wide">
            <label className="field-label" htmlFor="song-style">{tx('Beat mẫu')}</label>
            <div className="row gap">
              <select id="song-style" className="grow" value={s.style} onChange={(e) => set('style', e.target.value as BeatStyle)}>
                {STYLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <button type="button" className="btn btn-ghost" title={tx('Chọn kiểu nhịp hợp với bài')} onClick={() => {
                const g = suggestStyle({ ...s, tags: tagText.split(',').map((t) => t.trim()).filter(Boolean) }, flat);
                set('style', g.style);
                toast(tx('Tự chọn: {0} — {1}', STYLE_OPTIONS.find((o) => o.value === g.style)?.label, g.reason));
              }}>{tx('✨ Tự chọn')}</button>
            </div>
          </div>
          <label className="field wide">
            <span className="field-label">{tx('Thẻ (cách nhau bởi dấu phẩy)')}</span>
            <input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder={tx('trữ tình, bolero')} />
          </label>
          <label className="field wide">
            <span className="field-label">{tx('Ghi chú tập luyện')}</span>
            <textarea rows={2} value={s.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} />
          </label>
        </div>

        {s.sheet !== undefined && (
          <div className="edit-body">
            <div className="field-label row between">
              <span>{tx('Lời + hợp âm')}</span>
              <label className="capo-field">
                <span>{tx('Mỗi hợp âm')}</span>
                <select value={s.sheetBeats ?? beatsPerBar(s.timeSig)} onChange={(e) => { const v = Number(e.target.value); set('sheetBeats', v === beatsPerBar(s.timeSig) ? undefined : v); }}>
                  {beatsPerBar(s.timeSig) % 2 === 0 && <option value={beatsPerBar(s.timeSig) / 2}>{tx('Nửa ô nhịp')}</option>}
                  <option value={beatsPerBar(s.timeSig)}>{tx('Một ô nhịp')}</option>
                  <option value={beatsPerBar(s.timeSig) * 2}>{tx('Hai ô nhịp')}</option>
                </select>
              </label>
            </div>
            <p className="small muted">{tx('Hợp âm trong ngoặc vuông chen trong lời:')} <code>{tx('[Am]Em ơi Hà [F]Nội phố')}</code>{tx('. Dòng')} <code>{tx('# Điệp khúc')}</code> {tx('là tên đoạn.')}</p>
            <textarea className="tab-input" rows={14} value={s.sheet} onChange={(e) => set('sheet', e.target.value)} spellCheck={false} aria-label={tx('Lời + hợp âm')} />
          </div>
        )}

        <div className="edit-body">
          <div className="field-label row between">
            <span>{tx('Tab và lời')}</span>
            <details className="syntax-help">
              <summary>{tx('Cách ghi')}</summary>
              <ul>
                {isDanBau(harpType) && <li>Ghi <strong>{tx('điểm bồi')}</strong>: <code>b2</code> {tx('= 1/2 dây,')} <code>b3</code> = 1/3… <code>b8</code>; <code>b1</code> {tx('là dây buông. Nắn cần:')} <code>b4+2</code> {tx('lên 2 nửa cung,')} <code>b5-1</code> {tx('xuống nửa cung. Chạm sơ đồ bên dưới để nghe và thêm nốt, nút')} <strong>{tx('nắn ↑ / ↓')}</strong> {tx('để nắn.')}</li>}
                {isTranh(harpType) && <li>Ghi <strong>{tx('số dây')}</strong>: <code>1</code> {tx('là dây trầm nhất. Nốt không có trên dây thì nhấn:')} <code>7^</code> {tx('nhấn nửa cung,')} <code>7^^</code> {tx('nhấn một cung. Chạm sơ đồ đàn bên dưới để nghe và thêm nốt, nút')} <strong>{tx('nhấn ↑')}</strong> {tx('để thêm nhấn.')}</li>}
                {isKeyboard(harpType) && <li>Ghi <strong>{tx('tên nốt có quãng tám')}</strong>: <code>C4</code> {tx('(Đô giữa)')} <code>F#4</code> <code>Bb4</code> <code>C5</code>; {isPianica(harpType) ? <>{tx('pianica 32 phím từ')} <code>F3</code> {tx('tới')} <code>C6</code></> : harpType === 'piano88' ? <>{tx('piano 88 phím từ')} <code>A0</code> {tx('tới')} <code>C8</code></> : <>{tx('organ 61 phím từ')} <code>C2</code> {tx('tới')} <code>C7</code></>}{tx('. Chạm bàn phím bên dưới để nghe và thêm nốt.')}</li>}
                {isFretted(harpType) && <li>Ghi <strong>{tx('dây.phím')}</strong>: <code>1.0</code> {tx('dây 1 (dây mảnh nhất) buông,')} <code>2.3</code> {tx('dây 2 phím 3')}{harpType === 'guitar6' ? <>, <code>6.3</code> {tx('dây 6 (dây Mi trầm) phím 3')}</> : <>{tx('; ukulele dây 4 là dây Sol')}</>}{tx('. Chạm cần đàn bên dưới để nghe và thêm nốt.')}</li>}
                {isKalimba(harpType) && <li>Ghi <strong>{tx('số 1–7')}</strong> {tx('(Đô–Si theo tông kalimba), thêm')} <code>'</code> {tx('hoặc')} <code>°</code> {tx('để lên quãng tám:')} <code>1 2 3 5'</code>. <code>0</code> {tx('hoặc')} <code>r</code> {tx('là nghỉ.')}</li>}
                {rec && !isKalimba(harpType) && !isFretted(harpType) && !isKeyboard(harpType) && !isTranh(harpType) && !isDanBau(harpType) && <li>Ghi <strong>{tx('tên nốt có quãng tám')}</strong>: <code>F4</code> <code>Bb4</code> <code>C#5</code> ({isSaoTruc(harpType) ? tx('sáo trúc Đô từ G4: bịt hết lỗ ra Sol') : tx('sáo alto từ F4 tới G6; soprano ghi từ C4')}{tx('). Dưới mỗi nốt app vẽ thế bấm.')}</li>}
                {rec ? null : trem
                  ? <li>{tx('Kèn tremolo: lỗ lẻ là thổi, lỗ chẵn là hút. Gõ')} <code>3</code> hay <code>4</code> {tx('là đủ — app tự ghi lỗ hút thành')} <code>-4</code>{tx('. Kèn này không bend.')}</li>
                  : twoRow
                  ? <li>{tx('Tombo S-50: mỗi lỗ chỉ thổi hoặc chỉ hút (mỗi quãng tám 7 lỗ: thổi Đô, hút Rê, thổi Mi, hút Fa, thổi Sol, hút La, hút Si). Gõ')} <code>2</code> {tx('là đủ — app tự ghi lỗ hút thành')} <code>-2</code>.</li>
                  : <li><code>4</code> {tx('thổi lỗ 4,')} <code>-4</code> {tx('hút lỗ 4')}</li>}
            {trem || rec ? null : twoRow
                  ? <li><code>1&lt;</code> {tx('lỗ 1 hàng trên (Đô#),')} <code>-2&lt;</code> {tx('lỗ 2 hàng trên (Rê#) — hàng trên cao hơn hàng dưới nửa cung')}</li>
                  : chrom
                  ? <li><code>4&lt;</code> {tx('thổi lỗ 4 bấm nút gạt,')} <code>-4&lt;</code> {tx('hút bấm nút gạt (cao lên nửa cung)')}</li>
                  : <li><code>-3'</code> {tx('bend nửa cung,')} <code>-3''</code> bend 1 cung, <code>6o</code> overblow</li>}
                <li><code>4:2</code> {tx('giữ 2 phách,')} <code>4:0.5</code> {tx('nửa phách,')} <code>r</code> {tx('dấu nghỉ')}</li>
                <li>{tx('Dòng ngay dưới dòng tab là lời. Gạch nối tách âm tiết:')} <code>Hap-py</code>; <code>_</code> {tx('là nốt luyến')}</li>
                <li><code>{tx('# Điệp khúc')}</code> {tx('để đặt tên đoạn; dòng trống để ngắt câu')}</li>
              </ul>
            </details>
          </div>
          <div className={`keypad${trem ? ' tremolo' : ''}${rec ? ' recorder' : ''}`} role="toolbar" aria-label={tx('Bàn phím tab')}>
            {isDanBau(harpType) ? <BauChart harpKey={s.harpKey} nameStyle={settings.noteNames} onPick={pickHole} /> : isTranh(harpType) ? <TranhChart harpType={harpType} harpKey={s.harpKey} nameStyle={settings.noteNames} onPick={pickHole} /> : isKeyboard(harpType) ? <PianoChart harpType={harpType} nameStyle={settings.noteNames} onPick={pickHole} /> : isFretted(harpType) ? <FretboardChart harpType={harpType} nameStyle={settings.noteNames} onPick={pickHole} maxFret={12} /> : rec ? recNotes.map((n) => (
              <button type="button" key={n.token} className="blow" onClick={() => pickHole(n.token)} aria-label={tx('Nốt {0}', n.token)}><TokenText token={n.token} nameStyle={settings.noteNames} /></button>
            )) : trem || twoRow ? holes.map((h) => {
              const d = fixedDir(harpType, h) === 'draw';
              return <button type="button" key={h} className={d ? 'draw' : 'blow'} onClick={() => pickHole(`${d ? '-' : ''}${h}`)} aria-label={tx('Lỗ {0} {1}', h, d ? tx('hút') : tx('thổi'))}>{d ? `−${h}` : h}</button>;
            }) : <>
              <button type="button" className={`kp-mode${draw ? ' draw' : ''}`} onClick={() => setDraw(!draw)} aria-pressed={draw}>
                {draw ? tx('Hút') : tx('Thổi')}
              </button>
              {holes.map((h) => (
                <button type="button" key={h} className={draw ? 'draw' : 'blow'} onClick={() => pickHole(`${draw ? '-' : ''}${h}`)}>{draw ? `−${h}` : h}</button>
              ))}
            </>}
            {trem || rec ? null : chrom
              ? <button type="button" onClick={() => pickMod('<')} aria-label={twoRow ? tx('Hàng trên') : tx('Bấm nút gạt')}>&lt;</button>
              : <button type="button" onClick={() => pickMod("'")} aria-label={tx('Thêm bend')}>′</button>}
            {isDanBau(harpType) && <><button type="button" onClick={() => pickMod('+')} aria-label={tx('Nắn cần lên nửa cung')}>{tx('nắn ↑')}</button><button type="button" onClick={() => pickMod('-')} aria-label={tx('Nắn cần xuống nửa cung')}>{tx('nắn ↓')}</button></>}
            {isTranh(harpType) && <button type="button" onClick={() => pickMod('^')} aria-label={tx('Nhấn (nửa cung, một cung, bỏ nhấn)')}>{tx('nhấn ↑')}</button>}
            <button type="button" onClick={() => pickDur(':2')}>:2</button>
            <button type="button" onClick={() => pickDur(':0.5')}>:½</button>
            <button type="button" onClick={() => insert('r')}>{tx('nghỉ')}</button>
            <button type="button" onClick={() => insert('\n')} aria-label={tx('Xuống dòng')}>↵</button>
          </div>
          <div className="hear-row row gap wrap center">
            <button type="button" className={`chip${hearFirst ? ' on' : ''}`} aria-pressed={hearFirst} onClick={toggleHearFirst}>{tx('Nghe trước khi thêm')}</button>
            {hearFirst && (pend ? (
              <>
                <span className="hear-cur">{pend.token}{pend.dur}{pendNote ? <span className="muted"> ({midiToName(pendNote.midi, settings.noteNames)})</span> : <span className="danger"> — {BRAND.noun} {tx('này không có nốt đó')}</span>}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => hear(pend.token)} disabled={!pendNote}>{tx('Nghe lại')}</button>
                <button type="button" className="btn btn-primary btn-sm" onClick={addPending} disabled={!pendNote}>{tx('Thêm vào tab')}</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPend(null)}>{tx('Bỏ')}</button>
              </>
            ) : <span className="muted small">{tx('Chạm')} {rec ? tx('nốt') : tx('lỗ')} {tx('để nghe, rồi bấm “Thêm vào tab”.')}</span>)}
          </div>
          <textarea
            ref={taRef}
            className="tab-input"
            value={s.body}
            onChange={(e) => set('body', e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            rows={14}
            placeholder={placeholder}
            aria-label={tx('Nội dung tab')}
          />
          {(errors.length > 0 || warnings.length > 0) && (
            <ul className="issues">
              {[...errors, ...warnings].map((i, k) => (
                <li key={k} className={i.level}>{tx('Dòng {0}: {1}', i.lineNo, i.message)}</li>
              ))}
            </ul>
          )}
          <div className="row between center preview-head">
            <h2 className="h-small">{tx('Xem trước')}</h2>
            <MiniPlay p={preview} />
          </div>
          <TabView parsed={parsed} flat={flat} active={preview.active} showNames={settings.showNoteNames} nameStyle={settings.noteNames} size="s" harpType={harpType} harpKey={s.harpKey} />
        </div>
      </div>
      {/* gõ tab xong ở cuối trang: lưu luôn, khỏi cuộn ngược lên đầu */}
      <div className="edit-foot">
        <button type="button" className="btn btn-primary" onClick={save}><Icon name="check" size={18} /> {tx('Lưu bài')}</button>
      </div>
    </div>
  );
}
