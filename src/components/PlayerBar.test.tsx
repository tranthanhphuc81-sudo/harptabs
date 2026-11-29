// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PlayerBar } from './PlayerBar';
import type { PlayerState } from './usePlayer';

/** bộ phát giả: chỉ giữ opts để xem các nút bật / tắt đúng không */
function Harness() {
  const [opts, setState] = useState({ melody: true, sing: false, beat: true, click: false, countIn: false, bpm: 90, tempoScale: 1, style: 'ballad' } as unknown as PlayerState['opts']);
  const p = {
    playing: false, active: null, countIn: null, chord: null, accompNote: null, opts,
    setOpts: (o: Partial<PlayerState['opts']>) => setState((s) => ({ ...s, ...o })),
    play() {}, stop() {}, toggle() {}, beatAt: () => 0,
  } as unknown as PlayerState;
  return <PlayerBar p={p} />;
}

beforeEach(() => { globalThis.localStorage?.setItem('harptabs.pbCollapsed', '1'); });
afterEach(cleanup);

describe('nút Giai điệu', () => {
  it('thanh thu gọn vẫn có nút Giai điệu: tắt thì chỉ còn đệm; mở rộng thanh vẫn chỉ một nút, cùng trạng thái', () => {
    render(<Harness />);
    const btn = screen.getByRole('button', { name: /Giai điệu/ });
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(btn);
    expect(screen.getByRole('button', { name: /Giai điệu/ }).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Hiện đủ thanh điều khiển' }));
    const all = screen.getAllByRole('button', { name: /Giai điệu/ });
    expect(all).toHaveLength(1);
    expect(all[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('đang Đệm hát: bấm Giai điệu thì bật lại giai điệu, tắt Đệm hát', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Hiện đủ thanh điều khiển' }));
    fireEvent.click(screen.getByRole('button', { name: /Đệm hát/ }));
    expect(screen.getByRole('button', { name: /Giai điệu/ }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn thanh điều khiển' }));
    fireEvent.click(screen.getByRole('button', { name: /Giai điệu/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Hiện đủ thanh điều khiển' }));
    expect(screen.getByRole('button', { name: /Giai điệu/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /Đệm hát/ }).getAttribute('aria-pressed')).toBe('false');
  });
});
