import { useAppState } from './state';
import { useWakeLock } from './components/useWakeLock';
import { BRAND, ICON_DIR, IS_GUITAR_APP, IS_KALIMBA_APP, IS_ORGAN_APP, IS_TRANH_APP } from './appConfig';
import { lazy, Suspense, useEffect, useState } from 'react';
import { HashRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppStateProvider, useOnline } from './state';
import { ensureSeeded } from './lib/db';
import { Icon } from './components/Icon';
import { ThemeToggle } from './components/ThemeToggle';
import { ErrorBoundary } from './components/ErrorBoundary';
import { UpdateNotice } from './components/AppNotices';
import Library from './pages/Library';
import SongView from './pages/SongView';
import { t } from './lib/i18n';

// các trang ít mở hơn: tải khi cần để app mở nhanh (service worker vẫn lưu sẵn để chạy offline)
const SongEdit = lazy(() => import('./pages/SongEdit'));
const AiImport = lazy(() => import('./pages/AiImport'));
const Learn = lazy(() => import('./pages/Learn'));
const LessonPage = lazy(() => import('./pages/Learn').then((m) => ({ default: m.LessonPage })));
const Tuner = lazy(() => import('./pages/Tuner'));
const Jam = lazy(() => import('./pages/Jam'));
const BauPractice = lazy(() => import('./pages/BauPractice'));
const ChordPractice = lazy(() => import('./pages/ChordPractice'));
const PitchPractice = lazy(() => import('./pages/PitchPractice'));
const EarPractice = lazy(() => import('./pages/EarPractice'));
const PracticeLog = lazy(() => import('./pages/PracticeLog'));
const RhythmPractice = lazy(() => import('./pages/RhythmPractice'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const SharedSong = lazy(() => import('./pages/SharedSong'));

const NAV = [
  { to: '/', icon: 'library', label: t('Bài hát') },
  { to: '/ai', icon: 'scan', label: t('Nhập bài') },
  { to: '/learn', icon: 'learn', label: t('Học') },
  { to: '/tuner', icon: 'mic', label: t('Dò nốt') },
  { to: '/settings', icon: 'settings', label: t('Cài đặt') },
];

// trang con sáng đúng mục ở thanh điều hướng: trang bài / sửa bài / bài chia sẻ → Bài hát, các trang tập → Học
const LEARN_PAGES = ['/learn', '/jam', '/tap-', '/nghe-dap', '/nhat-ky'];
function navSection(pathname: string): string {
  if (pathname.startsWith('/ai')) return '/ai';
  if (pathname.startsWith('/tuner')) return '/tuner';
  if (pathname.startsWith('/settings')) return '/settings';
  if (LEARN_PAGES.some((p) => pathname.startsWith(p))) return '/learn';
  return '/';
}

// trang tải chậm (máy yếu, lần đầu mở): hiện vòng xoay sau một nhịp, tránh nháy khi tải nhanh
function PageLoading() {
  return (
    <div className="page page-loading" aria-busy="true">
      <span className="spinner" role="status" aria-label={t('Đang tải…')} />
    </div>
  );
}

function Shell() {
  const online = useOnline();
  // giữ màn hình sáng suốt lúc app đang mở (Cài đặt → Luôn giữ sáng); tay bận cầm kèn / sáo
  const { settings } = useAppState();
  useWakeLock(settings.keepAwakeAlways ?? true);
  // cỡ hình dưới mỗi nốt (bàn phím pianica, thế bấm sáo, phím kalimba) dùng chung mọi trang có tab
  useEffect(() => { document.documentElement.style.setProperty('--finger-scale', String(settings.fingerScale ?? 1)); }, [settings.fingerScale]);
  const { pathname } = useLocation();
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    ensureSeeded()
      .then(() => setReady(true))
      .catch((e) => { setErr(String(e?.message ?? e)); setReady(true); });
    // mọi bài chỉ nằm trên máy: xin trình duyệt đừng tự xoá khi máy đầy bộ nhớ
    navigator.storage?.persist?.().catch(() => {});
  }, []);

  return (
    <div className="app">
      <nav className="nav" aria-label={t('Điều hướng chính')}>
        <div className="nav-brand" aria-hidden="true">
          <img className="brand-icon" src={`${import.meta.env.BASE_URL}${ICON_DIR}icon.svg`} alt="" width={36} height={36} />
          <span className="brand-name">{BRAND.line1}<br />{BRAND.line2}</span>
        </div>
        {NAV.map((n) => (
          <Link key={n.to} to={n.to} className={`nav-item${navSection(pathname) === n.to ? ' active' : ''}`} aria-current={navSection(pathname) === n.to ? 'page' : undefined}>
            <Icon name={n.icon} size={22} />
            <span>{n.label}</span>
          </Link>
        ))}
        <div className="nav-theme"><ThemeToggle /></div>
      </nav>
      <main className="main">
        <UpdateNotice />
        {!online && <div className="offline-pill" role="status">{t('Đang offline — mọi thứ vẫn dùng được, trừ phần nhờ AI')}</div>}
        {err && <div className="alert error">{t('Không mở được kho dữ liệu trên máy: {0}. Hãy tắt chế độ ẩn danh hoặc cho phép lưu trữ.', err)}</div>}
        {ready && (
          <ErrorBoundary key={pathname}>
          <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/" element={<Library />} />
            <Route path="/new" element={<SongEdit />} />
            <Route path="/song/:id" element={<SongView />} />
            <Route path="/song/:id/edit" element={<SongEdit />} />
            <Route path="/ai" element={<AiImport />} />
            <Route path="/learn" element={<Learn />} />
            <Route path="/learn/:lessonId" element={<LessonPage />} />
            <Route path="/tuner" element={<Tuner />} />
            {/* trang tập của nhạc cụ khác app (gõ thẳng đường dẫn, link cũ) → về trang Học */}
            <Route path="/jam" element={IS_TRANH_APP ? <Navigate to="/learn" replace /> : <Jam />} />
            <Route path="/tap-boi-am" element={IS_TRANH_APP ? <BauPractice /> : <Navigate to="/learn" replace />} />
            <Route path="/tap-hop-am" element={IS_GUITAR_APP ? <ChordPractice /> : <Navigate to="/learn" replace />} />
            <Route path="/tap-cao-do" element={IS_GUITAR_APP || IS_KALIMBA_APP || IS_ORGAN_APP ? <Navigate to="/learn" replace /> : <PitchPractice />} />
            <Route path="/nghe-dap" element={<EarPractice />} />
            <Route path="/nhat-ky" element={<PracticeLog />} />
            <Route path="/tap-nhip" element={<RhythmPractice />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/shared" element={<SharedSong />} />
            <Route path="*" element={<Library />} />
          </Routes>
          </Suspense>
          </ErrorBoundary>
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </AppStateProvider>
  );
}
