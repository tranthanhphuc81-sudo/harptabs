// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { blankSong, db } from '../lib/db';

// micro giả: test tự gọi onReading
type Reading = { nearest: number; cents: number; rms: number; midi: number; hz: number; clarity: number };
const mics: { onReading?: (r: Reading | null) => void; opts: { minHz?: number }; stopped: boolean }[] = [];
vi.mock('../audio/pitch', () => ({
  VOICE_MIC: { minHz: 75 },
  MicPitch: class {
    onReading?: (r: Reading | null) => void;
    windowDelay = 0;
    stopped = false;
    constructor(public opts: { minHz?: number } = {}) { mics.push(this); }
    async start() {}
    stop() { this.stopped = true; }
  },
}));
const { default: SongView } = await import('./SongView');

beforeAll(() => {
  window.matchMedia ??= ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  window.scrollBy = (() => {}) as typeof window.scrollBy;
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  (globalThis as Record<string, unknown>).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (globalThis as Record<string, unknown>).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
});
beforeEach(async () => {
  mics.length = 0;
  // mỗi test mở trang với thanh điều khiển thu gọn (app nhớ lựa chọn mở rộng của test trước)
  globalThis.localStorage?.setItem('harptabs.pbCollapsed', '1');
  await db.songs.clear();
  // kèn C: 4 = C5 (72), 5 = E5 (76), 6 = G5 (79), -4 = D5 (74), -5 = F5 (77), 7 = C6 (84)
  await db.songs.put(blankSong({ id: 'f', title: 'Theo thử', body: '4 5 6 -4 -5 7 4', harpKey: 'C' }));
});
afterEach(cleanup);

const open = async (expandBar = true) => {
  render(
    <MemoryRouter initialEntries={['/song/f']}>
      <Routes><Route path="/song/:id" element={<SongView />} /></Routes>
    </MemoryRouter>,
  );
  // chờ trang tải xong bài (máy CI chậm); thanh điều khiển thu gọn: mở ra khi cần thấy đủ nút
  const expand = await screen.findByRole('button', { name: 'Hiện đủ thanh điều khiển' }, { timeout: 8000 });
  if (expandBar) fireEvent.click(expand);
};

/** thổi một nốt: vài khung đều rồi khoảng lặng */
const blow = (midi: number) => act(async () => {
  const mic = mics[mics.length - 1];
  for (let i = 0; i < 8; i++) mic.onReading?.({ nearest: midi, cents: 3, rms: 0.1, midi, hz: 440, clarity: 0.95 });
  for (let i = 0; i < 4; i++) mic.onReading?.(null);
});

const notes = () => [...document.querySelectorAll<HTMLElement>('.tabview .nt')];
const cls = (re: RegExp) => notes().map((n, i) => (re.test(n.className) ? i : -1)).filter((i) => i >= 0);

describe('Theo dõi: nghe micro, đoán đang ở nốt nào', () => {
  it('chưa chơi: 3 nốt đầu sáng dần; chơi tới đâu sáng tới đó, sai thì đứng, bỏ nốt thì nhảy', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: /Theo dõi/ }));
    await waitFor(() => expect(mics.length).toBe(1));
    await screen.findByText(/Cứ chơi tự nhiên/);
    expect(cls(/is-active/)).toEqual([]);
    expect(cls(/is-next-1/)).toEqual([0]);
    expect(cls(/is-next-2/)).toEqual([1]);
    expect(cls(/is-next-3/)).toEqual([2]);

    await blow(72);
    expect(cls(/is-active/)).toEqual([0]);
    expect(cls(/is-next-1/)).toEqual([1]);

    await blow(73); // nốt sai
    expect(cls(/is-active/)).toEqual([0]);

    await blow(79); // bỏ nốt 5, thổi luôn 6
    expect(cls(/is-active/)).toEqual([2]);
    expect(cls(/is-next-1/)).toEqual([3]);
    expect(cls(/is-next-3/)).toEqual([5]);
  });

  it('chạm nốt thì theo từ đó; bấm Theo dõi lần nữa thì tắt micro', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: /Theo dõi/ }));
    await waitFor(() => expect(mics.length).toBe(1));
    await screen.findByText(/Cứ chơi tự nhiên/);
    fireEvent.click(notes()[4]);
    await waitFor(() => expect(cls(/is-next-1/)).toEqual([4]));
    await blow(77);
    expect(cls(/is-active/)).toEqual([4]);

    fireEvent.click(screen.getByRole('button', { name: /Theo dõi/ }));
    expect(mics[0].stopped).toBe(true);
    expect(screen.queryByText(/Cứ chơi tự nhiên/)).toBeNull();
    expect(cls(/is-next/)).toEqual([]);
  });

  it('nút Theo dõi nằm cạnh Tự cuộn (thanh điều khiển thu gọn hay mở rộng đều chỉ một nút); đang theo dõi có thanh nổi để dừng', async () => {
    await open(false);
    expect(screen.getAllByRole('button', { name: /Theo dõi/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Theo dõi/ }).closest('.view-tools')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hiện đủ thanh điều khiển' }));
    expect(screen.getAllByRole('button', { name: /Theo dõi/ })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /Theo dõi/ }));
    await waitFor(() => expect(mics.length).toBe(1));
    expect(await screen.findByText('Đang theo dõi')).toBeTruthy();
    await blow(72);
    expect(document.querySelector('.follow-bar small')?.textContent).toMatch(/· 1\/7$/);

    fireEvent.click(screen.getByRole('button', { name: 'Dừng theo dõi' }));
    expect(mics[0].stopped).toBe(true);
    expect(screen.queryByText('Đang theo dõi')).toBeNull();
  });
});
