// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../lib/types';

// micro giả: test tự gọi onReading
type Reading = { nearest: number; cents: number; rms: number; midi: number; hz: number; clarity: number };
const mics: { onReading?: (r: Reading | null) => void }[] = [];
vi.mock('../audio/pitch', () => ({
  MicPitch: class {
    onReading?: (r: Reading | null) => void;
    constructor() { mics.push(this); }
    async start() {}
    stop() {}
  },
}));
const played: number[] = [];
vi.mock('../audio/engine', () => ({ previewNote: (m: number) => played.push(m) }));
let harpType = 'guitar6';
vi.mock('../state', () => ({
  useAppState: () => ({ settings: { ...DEFAULT_SETTINGS, defaultHarpType: harpType, defaultHarpKey: 'C' }, ready: true, update() {}, toast() {} }),
}));
const { default: Tuner } = await import('./Tuner');

beforeAll(() => {
  window.matchMedia ??= ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});
beforeEach(() => { mics.length = 0; played.length = 0; harpType = 'guitar6'; });
afterEach(cleanup);

const open = async () => {
  render(<MemoryRouter><Tuner /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: /Bật micro/ }));
  await waitFor(() => expect(mics.length).toBe(1));
};
/** nghe một cao độ (midi lẻ: lệch cent) */
const hear = (midi: number) => act(async () => {
  const nearest = Math.round(midi);
  mics[0].onReading?.({ nearest, cents: (midi - nearest) * 100, rms: 0.1, midi, hz: 440, clarity: 0.95 });
});
const strings = () => [...document.querySelectorAll<HTMLElement>('.ts-str')];
const lit = () => strings().map((b, i) => (b.classList.contains('on') ? i : -1)).filter((i) => i >= 0);

describe('Dò nốt guitar / ukulele: hàng dây buông', () => {
  it('guitar: 6 dây E A D G B E từ dây 6 tới dây 1; chạm dây phát nốt chuẩn', async () => {
    render(<MemoryRouter><Tuner /></MemoryRouter>);
    expect(strings().map((b) => b.querySelector('.ts-num')!.textContent)).toEqual(['dây 6', 'dây 5', 'dây 4', 'dây 3', 'dây 2', 'dây 1']);
    expect(strings().map((b) => b.querySelector('.ts-name')!.textContent)).toEqual(['E', 'A', 'D', 'G', 'B', 'E']);
    fireEvent.click(strings()[0]);
    expect(played).toEqual([40]);
  });

  it('dây lệch hơn nửa cung vẫn nhận đúng dây và báo căng / nới; chuẩn thì báo chuẩn', async () => {
    await open();
    // dây 6 (E2 = 40) chùng gần một cung: kim cent chỉ thấy nốt D, hàng dây vẫn nói dây 6 thấp 180 cent
    await hear(38.2);
    expect(lit()).toEqual([0]);
    expect(screen.getByText('Dây 6 thấp 180 cent — vặn khoá căng thêm')).toBeTruthy();
    // dây 3 (G3 = 55) hơi cao
    await hear(55.3);
    expect(lit()).toEqual([3]);
    expect(screen.getByText('Dây 3 cao 30 cent — nới dây bớt')).toBeTruthy();
    // dây 1 (E4 = 64) chuẩn
    await hear(64.05);
    expect(lit()).toEqual([5]);
    expect(strings()[5].classList.contains('ok')).toBe(true);
    expect(screen.getByText('Dây 1 chuẩn')).toBeTruthy();
    // nốt xa mọi dây buông (đang bấm phím cao): không dây nào sáng
    await hear(72);
    expect(lit()).toEqual([]);
  });

  it('ukulele: dây 4 → 1 là G C E A (dây 4 Sol cao)', async () => {
    harpType = 'ukulele4';
    render(<MemoryRouter><Tuner /></MemoryRouter>);
    expect(strings().map((b) => b.querySelector('.ts-name')!.textContent)).toEqual(['G', 'C', 'E', 'A']);
  });

  it('kèn harmonica không có hàng dây', () => {
    harpType = 'diatonic';
    render(<MemoryRouter><Tuner /></MemoryRouter>);
    expect(strings()).toHaveLength(0);
  });
});
