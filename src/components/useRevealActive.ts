import { RefObject, useEffect } from 'react';

/**
 * Sơ đồ cuộn ngang (đàn tranh nhiều dây, cần đàn guitar) trên điện thoại chỉ thấy một phần: nốt đang tô / đang chọn
 * nằm ngoài khung thì cuộn tới, đặt giữa khung. Nốt đã thấy thì để yên (không giật khung mỗi lần đổi nốt).
 */
export function useRevealActive(wrap: RefObject<HTMLElement>, key: string) {
  useEffect(() => {
    const w = wrap.current;
    if (!w || w.scrollWidth <= w.clientWidth) return;
    const el = w.querySelector<HTMLElement>('.on, .sel');
    if (!el) return;
    const wr = w.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.left >= wr.left && er.right <= wr.right) return;
    // cuộn thẳng (như bàn phím organ): cuộn mượt có máy / trình duyệt bỏ qua
    w.scrollLeft = w.scrollLeft + er.left - wr.left - (wr.width - er.width) / 2;
  }, [wrap, key]);
}
