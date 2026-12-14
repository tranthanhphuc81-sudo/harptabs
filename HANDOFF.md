# BÀN GIAO DỰ ÁN (PROJECT HANDOFF)

> **Dự án**: HarpTabs / Sổ Tab — Sổ tab và ứng dụng luyện tập nhạc cụ chạy Offline-first PWA  
> **Tác giả**: Trần Thanh Phúc (0913.65.65.39)  
> **Thời điểm bàn giao**: 04/12/2026 (lần trước: 30/11/2026)  
> **Trạng thái kiểm thử**: 93/93 test suites passed (955 tests), TypeScript check 0 lỗi.  
> **Commit mới nhất lúc bàn giao**: đợt 6.7 (sau `a8ba438`) trên `main` — đã deploy lên harptabs.pages.dev.

---

## 1. TỔNG QUAN DỰ ÁN

Dự án là một **Monorepo / Single Codebase** xây dựng ứng dụng web/PWA hỗ trợ đọc, chuyển soạn, nghe thử, nhập liệu và luyện tập âm nhạc cho **7 dòng nhạc cụ riêng biệt** (được phân phối thành 7 ứng dụng PWA / Google Play độc lập):

1. **Harmonica (Sổ Tab Harmonica)**: Diatonic 10 lỗ (Richter), Chromatic 12/14/16 lỗ, Chromatic Tombo S-50, Tremolo 24 lỗ, Trochilus Solo tuning.
2. **Guitar & Ukulele (Sổ Tab Guitar)**: Guitar 6 dây tiêu chuẩn, Ukulele 4 dây tiêu chuẩn; hỗ trợ Capo, sơ đồ thế bấm Fretboard, quạt chả Strumming, Chord sheet lời + hợp âm.
3. **Kalimba (Sổ Tab Kalimba)**: Đàn Kalimba 17 phím (phím Đô ở giữa toả ra hai bên).
4. **Sáo (Sổ Tab Sáo)**: Sáo Recorder (Alto/Soprano), Sáo trúc 6 lỗ (hệ Mão Mèo / nốt nhạc Việt Nam), Ocarina 6 lỗ / 12 lỗ.
5. **Pianica / Melodica (Sổ Tab Pianica)**: Đàn melodica / pianica 32 phím và 37 phím.
6. **Đàn Tranh & Đàn Bầu (Sổ Tab Đàn Tranh)**: Đàn tranh Việt Nam (16 dây, 17 dây, 19 dây) và Đàn Bầu (thang âm bội + cần uốn nốt).
7. **Organ & Piano (Sổ Tab Organ)**: Organ 61 phím, Piano 88 phím; tính năng tự động gợi ý số ngón tay phải (fingering) thông minh.

---

## 2. NGĂN XẾP CÔNG NGHỆ (TECH STACK)

- **Frontend Core**: React 18 (Strict Mode), TypeScript 5.6, Vite 6, React Router DOM v6 (HashRouter cho tương thích offline & app nhúng).
- **Lưu trữ Offline**: IndexedDB thông qua thư viện `dexie` & `dexie-react-hooks`. Toàn bộ bài hát, cấu hình, nhật ký luyện tập, file đính kèm được lưu cục bộ trên thiết bị người dùng.
- **Xử lý âm thanh (Web Audio API)**:
  - Bộ tổng hợp âm thanh đa dạng: kèn harmonica, sáo, guitar acoustic/nylon, piano/organ, kalimba, bộ gõ drum kit, metronome.
  - Phân tích cao độ theo thời gian thực (Pitch Detection): thuật toán Autocorrelation + YIN + lọc nhiễu + FFT để bắt nốt qua micro.
  - Nhận diện nhịp và onset (Onset Detection): chấm điểm độ chính xác khi dậm nhịp / gõ phách.
  - Bộ phối nhạc nền tự động (Accompaniment & Backing Track generator): hỗ trợ các điệu ballad, waltz, march, swing, shuffle, slow rock, bossa nova, train beat...
- **Nhận diện thị giác & Nhập liệu thông minh**:
  - **OMR (Optical Music Recognition)**: Thuật toán Canvas/SVG tự phát triển đọc bản nhạc in, khuông nhạc (staff), khoá Sol, khoá Fa, hoá biểu thăng/giáng, nốt móc, vạch nối, dấu nhắc lại, ngoặc lần 1/lần 2.
  - **OCR**: `tesseract.js` nhận diện lời bài hát tiếng Việt/Anh và tên hợp âm từ ảnh chụp.
  - **Audio Transcribe**: Tự động chuyển đổi bản thu micro / file ghi âm thành tab.
- **PWA & Build System**: `vite-plugin-pwa` tạo Service Worker, bộ nhớ đệm cache-first chạy hoàn toàn khi không có mạng.
- **Backend / Worker**: Cloudflare Workers (`worker/`) cho các tác vụ AI tùy chọn (Gemini API) với cơ chế bảo vệ quota, trả lại lượt khi lỗi.

---

## 3. CẤU TRÚC THƯ MỤC CHÍNH

```
harptabs/
├── index.html                   # HTML gốc, nạp font Barlow, Barlow Condensed
├── package.json                 # Định nghĩa dependencies, scripts build/test
├── tsconfig.json                # Cấu hình TypeScript
├── vite.config.ts               # Cấu hình Vite & PWA
├── HANDOFF.md                   # File tài liệu bàn giao hiện tại
├── scripts/                     # Scripts build tiện ích (copy worker OCR, asset...)
├── store/                       # Thư mục chứa tài nguyên Google Play cho cả 7 app (ảnh chụp màn hình, mô tả, logo)
├── landing/                     # Trang web giới thiệu sotab.pages.dev
├── worker/                      # Cloudflare Worker hỗ trợ AI & rate limit
└── src/
    ├── appConfig.ts             # Nhận diện app hiện tại dựa trên biến VITE_APP
    ├── App.tsx                  # Điều hướng chính, thanh điều hướng dưới đáy (Nav)
    ├── main.tsx                 # Điểm khởi đầu React
    ├── state.tsx                # Context quản lý trạng thái toàn cục & Settings
    ├── audio/                   # Toàn bộ logic Web Audio API
    │   ├── engine.ts            # Khởi tạo AudioContext, nạp synth
    │   ├── player.ts            # Trình phát nốt & giai điệu
    │   ├── backingPlayer.ts     # Phát nhạc đệm và hoà âm
    │   ├── pitch.ts             # Dò cao độ (tuner, luyện tập)
    │   ├── harmony.ts           # Thuật toán đoán hợp âm & dịch giọng
    │   ├── harmonyBench.ts      # Bộ đối chiếu kiểm thử độ chuẩn hợp âm
    │   └── patterns.ts          # Các mẫu tiết tấu trống & bass đệm
    ├── components/              # Các UI components tái sử dụng
    │   ├── TabView.tsx          # Hiển thị ô nốt / tab harmonica, sáo, kalimba...
    │   ├── Fretboard.tsx        # Cần đàn guitar & ukulele
    │   ├── Keyboard.tsx         # Bàn phím piano / organ / pianica
    │   ├── HarpDiagram.tsx      # Sơ đồ nốt kèn harmonica 10 lỗ
    │   ├── DanBau.tsx / Tranh.tsx # Sơ đồ nốt đàn bầu và đàn tranh
    │   ├── ChordSheet.tsx       # Hiển thị lời kèm hợp âm
    │   ├── StrumStrip.tsx       # Dải biểu diễn điệu quạt chả guitar
    │   └── SongNotes.tsx        # Ô ghi chú bài hát có nút xem thêm / thu gọn
    ├── data/                    # Dữ liệu bài hát mẫu & bài học
    │   ├── lessons.ts           # Bài học Harmonica offline (6 nhóm)
    │   ├── guitarLessons.ts, kalimbaLessons.ts, organLessons.ts, ... # Bài học từng nhạc cụ
    │   ├── samples.ts           # Bài mẫu cơ bản & gộp danh sách
    │   ├── samples2.ts          # Bài mẫu bổ sung (nhi đồng, giáng sinh...)
    │   ├── samples3.ts          # Bài mẫu folk, blues, country, vị trí 2 & 3
    │   ├── samples4.ts          # Bài mẫu cho Chromatic & Tremolo
    │   └── licks.ts, jazzLicks.ts # Thư viện lick blues & jazz
    ├── lib/                     # Thư viện thuật toán cốt lõi
    │   ├── db.ts                # Cơ sở dữ liệu Dexie IndexedDB
    │   ├── harp.ts              # Nhạc lý kèn harmonica, nốt từng lỗ, vị trí (positionKey)
    │   ├── tabText.ts           # Parser cú pháp harptab, tính phách
    │   ├── converter.ts         # Thuật toán chuyển đổi bài hát giữa các nhạc cụ
    │   ├── omr.ts               # Nhận diện khuông nhạc từ hình ảnh
    │   ├── lyricOcr.ts          # OCR nhận diện lời tiếng Việt
    │   ├── audioTranscribe.ts   # Dò tab từ file âm thanh / micro
    │   └── autoScroll.ts        # Thuật toán tự cuộn trang theo nhịp
    └── pages/                   # Các màn hình ứng dụng
        ├── Library.tsx          # Thư viện bài hát (nhớ vị trí cuộn & bộ lọc)
        ├── SongView.tsx         # Trang xem và chơi bài hát
        ├── SongEdit.tsx         # Trang sửa bài & sửa nốt trực tiếp
        ├── Learn.tsx            # Trang danh sách bài học & chi tiết bài học
        ├── Jam.tsx / JazzJam.tsx# Trang tập ngẫu hứng trên nền nhạc Blues / Jazz
        ├── Tuner.tsx            # Máy dò nốt & so cao độ qua micro
        ├── PitchPractice.tsx    # Luyện cao độ & kỹ thuật bend
        ├── RhythmPractice.tsx   # Luyện tập nhịp và dậm chân
        ├── EarPractice.tsx      # Luyện nghe và phản xạ câu nhạc (Call & Response)
        ├── ScanImport.tsx       # Quét bản nhạc qua camera / ảnh chụp
        ├── FileImport.tsx       # Nhập file MIDI, MusicXML, PDF
        └── Settings.tsx         # Cài đặt giao diện, bảng màu, sao lưu dữ liệu
```

---

## 4. CƠ CHẾ MULTI-APP & PHÂN BIỆT NHẠC CỤ

Mỗi app được đóng gói độc lập thông qua biến môi trường `VITE_APP`:
- `VITE_APP=harmonica` (mặc định)
- `VITE_APP=guitar`
- `VITE_APP=kalimba`
- `VITE_APP=recorder`
- `VITE_APP=pianica`
- `VITE_APP=tranh`
- `VITE_APP=organ`

File `src/appConfig.ts` xuất các cờ Boolean (`IS_GUITAR_APP`, `IS_ORGAN_APP`, `IS_TRANH_APP`...) để:
1. Nạp đúng danh mục bài học (`LESSONS`).
2. Tự động chuyển đổi thư viện bài mẫu phù hợp với âm vực và thế bấm của nhạc cụ đó.
3. Ẩn/hiện các công cụ phù hợp (ví dụ: app Harmonica có bảng tra vị trí kèn và Jam blues; app Guitar có Capo và quạt chả; app Tranh có nốt ngũ cung Hò Xự Xang Xê Cống; app Organ có số ngón tay).
4. Áp dụng bảng màu và biểu tượng nhạc cụ tương ứng trên thanh tiêu đề và manifest PWA.

---

## 5. CÁC TÍNH NĂNG CỐT LÕI ĐÃ HOÀN THÀNH

- **Thư viện bài hát (Library)**: Hỗ trợ tìm kiếm, phân loại theo nhạc cụ, đánh dấu bài yêu thích. Gần đây nhất đã hoàn thiện tính năng nhớ đúng vị trí cuộn trang và bộ lọc khi người dùng bấm quay lại từ trang chi tiết bài hát.
- **Trình xem tab (SongView)**: Giao diện trực quan phân biệt nốt thổi (vàng đồng), nốt hút (xanh dương), nốt bend (dấu phẩy đỏ), trường độ nốt. Chế độ **Tự cuộn (Auto-scroll)** theo nhịp từ 30% đến 200% tempo. Nút đổi kèn / đổi tông tự động tối ưu hóa lỗ thổi ít bend nhất.
- **Nhập liệu & Chuyển đổi**:
  - Đọc và phân tích file MIDI, MusicXML, PDF bản nhạc.
  - Bộ quét OMR đọc ảnh bản nhạc thật, nhận diện nốt móc, nốt chấm dôi, dấu thăng/giáng, ngoặc nhắc lại.
  - Chuyển đổi qua lại giữa kèn diatonic, chromatic, tremolo, guitar, ukulele, kalimba, sáo, pianica, đàn tranh, organ.
- **Luyện tập tương tác qua Micro**:
  - **Tập nhịp**: Máy đếm nhịp + micro lắng nghe tiếng vỗ/gõ, đo độ sai lệch mili-giây và vẽ biểu đồ nhịp nhanh/chậm.
  - **Tập nghe - đáp**: Máy chơi câu mẫu trích từ bài quen, người dùng chơi lại qua micro, hệ thống chấm điểm từng nốt.
  - **Luyện bend & cao độ**: Bắt chính xác từng nấc bend nửa cung, 1 cung, 1 cung rưỡi.
  - **Nhật ký luyện tập**: Tự động lưu lịch sử tập, chuỗi ngày tập liên tục (streak), biểu đồ 7 ngày.
- **Dò nốt (Tuner)**: Giao diện trực quan hiển thị tên nốt, độ lệch cent, thế bấm/lỗ kèn tương ứng cho từng nhạc cụ.

---

## 6. THAY ĐỔI TỪ LẦN BÀN GIAO TRƯỚC (19/11 → 04/12/2026)

### 6.1. Song ngữ Việt / Anh (20/11) — xong toàn bộ
- Giao diện (`4649bd0`), nội dung bài học / lick / bài mẫu (`5358de2`, sửa lỗi máy mới mở bằng English `0a472e6`).
- Mô tả Google Play + ảnh chụp tiếng Anh cho 7 app (`store/<app>/listing.en.md`, `feature-en.png`, `screenshots-en/`), trang giới thiệu `landing/index.html` song ngữ (`7d94f2a`).
- Nút VI | EN ở góc trên phải mọi trang (`2e51257`); link "Mở app" từ landing không còn ép ngôn ngữ (`af74c0b`).
- Thông báo "Có bản mới – Cập nhật" nổi ở đầu màn hình (`4e72f3b`).

### 6.2. Chế độ Theo dõi / Follow mode (28–29/11)
- Trang bài hát: cứ chơi tự do, app nghe micro đoán đang ở nốt nào và tự cuộn tới đó (`748f48a`). Nút "Theo dõi" nằm ở hàng tuỳ chọn cạnh "Tự cuộn" (`1d1b718`).
- Chống nhảy nốt khi nghe nhạc cụ thật: cân nhắc cả chuỗi nốt vừa nghe; tiếng lạ thì đứng yên, bỏ một nốt nhảy ngay, sang đoạn khác cần ~4 nốt khớp, chơi lại từ đầu thì về đầu bài sau 2 nốt (`b6b0e17`). Test: `src/pages/SongView.follow.test.tsx`.
- Mô tả Play, landing và ảnh Play của 7 app đã giới thiệu Theo dõi (`2664d77`, `25de8d9`, `f0e2c6e`).

### 6.3. Nhập bài và trang bài hát (29–30/11)
- Nhập bài → Bản thu có chế độ **Huýt sáo**: lọc âm trầm, chỉ nghe vùng tiếng huýt, hạ quãng tám tự động (`82c3af3`).
- Chế độ **Bài hát gốc (MP3)** hết "cà lăm" (14/12): trước đây âm lượng dùng để nhận ra chỗ hát lại nốt mới là âm lượng cả bài (gồm trống), nên một nốt ngân bị cắt ở mỗi tiếng trống. Giờ `trackMelodyInMix` trả `rms` = độ to của riêng giai điệu, và tách nốt bằng `segmentMix` (`src/lib/melodyMix.ts`, ngưỡng hát lại 25% / ×3 thay vì 45% / ×1.8). Test trong `melodyMix.test.ts` có trống theo phách, giọng to nhỏ và nốt lặp thật.
- Chế độ **Bài hát gốc (MP3)** bỏ nốt lạc của nhạc đệm (14/12): lúc giọng nghỉ (vừa dứt nốt, nghỉ giữa câu, nhạc dạo sát chỗ hát) đường giai điệu bám sang hợp âm / bè trầm. `segmentMix` bỏ nốt nhỏ hơn 30% mức giọng hát trong ±6 giây (so tại chỗ để đoạn hát nhỏ vẫn giữ đủ). Thêm: nốt đang ngân giữ nguyên khi cùng cao độ và độ to của giọng không tụt quá nửa, kể cả khi âm lượng cả bài thoáng dưới ngưỡng lặng — trước đây đoạn hát nhỏ bị ngắt vụn. Còn tồn: giọng chỉ to ngang một nốt hợp âm đệm thì có thể lọt nốt lạc; nhạc dạo dài cách xa chỗ hát (> 6 giây) vẫn ra nốt của nhạc đệm; chưa đo trên MP3 thật.
- Nút "Giai điệu" hiện cả khi thanh phát thu gọn (hàng nhỏ trên nút Phát); tắt thì chỉ còn đệm, nốt vẫn sáng và tab vẫn cuộn (`410d152`).
- Số phím guitar / ukulele không còn bị che trong ô nốt (`50fdbe8`).
- GitHub Actions nâng lên bản chạy Node.js 24 (`7d4e7df`); Node build app vẫn là 22.

### 6.4. Rà soát UI/UX trên điện thoại (30/11)
- Thanh điều hướng sáng đúng mục ở trang con: trang bài / sửa bài / bài chia sẻ → **Bài hát**; `/jam`, `/tap-*`, `/nghe-dap`, `/nhat-ky`, `/learn/*` → **Học** (hàm `navSection()` trong `src/App.tsx`) (`e1dd2d5`).
- Danh sách bài: bài kèn chromatic không còn thụt chữ lệch cột; nút "Chọn" trên điện thoại giữ chữ (class `.keep-label`); "Xong" có bản tiếng Anh.
- Thêm/Sửa bài: "Beat mẫu" chiếm cả hàng (trước bị bóp còn mũi tên), "Độ khó" cạnh "Phách lấy đà", thêm nút **Lưu bài ở cuối trang** (`.edit-foot`).
- Trang tải chậm (lazy chunk) hiện vòng xoay sau 0,3 giây thay vì trang trắng (`PageLoading` trong `App.tsx`).
- Tự cuộn: nút chạy là nút có chữ **"Cuộn" / "Dừng"** kèm biểu tượng `scrollDown` / `pause` (`src/components/Icon.tsx`), không còn là nút ▶ cam giống nút phát nhạc (`8aed156`).
- Thanh Tự cuộn **đối xứng** với thanh phát thu gọn: cùng kiểu kính mờ, cùng cao (106px), cùng mép trên / dưới, lề trái = lề phải; hàng trên `− tốc độ +` ↔ "Giai điệu", hàng dưới "Cuộn" ↔ ▶. Trên máy tính thanh Tự cuộn và thanh Theo dõi bắt đầu từ mép trái nội dung, không còn đè thanh điều hướng bên (`df8d588`).
- Đã rà và thấy ổn, không sửa: Nhập bài (4 tab), Học + trang bài học, Dò nốt, Cài đặt, trang bài hát (phần tab).

### 6.5. Rà UI/UX 6 app còn lại (04/12)
- Đã rà trên điện thoại 375px (danh sách bài, trang bài, Học, Dò nốt): guitar, kalimba, sáo, pianica, đàn tranh, organ. Kalimba, sáo, pianica, organ thấy ổn, không sửa.
- **Dò nốt guitar / ukulele**: thêm hàng dây buông như máy lên dây (guitar E A D G B E từ dây 6 → 1, ukulele G C E A). Gảy dây buông thì dây đó sáng lên và báo lệch so với **chính dây đó** ("Dây 6 thấp 180 cent — vặn khoá căng thêm"), kể cả khi lệch hơn nửa cung (kim cent chỉ so với nốt gần nhất nên không nói đúng). Chạm một dây để nghe nốt chuẩn. Component `OpenStrings` trong `src/pages/Tuner.tsx`, test `src/pages/Tuner.test.tsx`.
- Chữ "Cao … cent" ở kim dò nốt trước chưa dịch sang English.
- **Sơ đồ đàn tranh và cần đàn guitar tự cuộn** tới dây / phím đang tô khi nó nằm khuất (điện thoại chỉ thấy ~10 dây tranh, ~7 phím guitar) — hook `src/components/useRevealActive.ts` (bàn phím organ / pianica đã có từ trước). Dòng chú thích dưới sơ đồ tranh không còn bị cuộn ngang theo.
- **Nhãn đọc màn hình của ô nốt** theo nhạc cụ (trước mọi app đều đọc "thổi lỗ 3.0"): guitar "dây 3 phím 0, nốt G", tranh "dây 5, nhấn nửa cung", kalimba "phím 1, quãng tám trên", sáo / pianica / organ "nốt F" — hàm `noteLabel()` trong `TabView.tsx`, test `src/components/noteLabel.test.ts`.
- Ô nốt không có lời không còn thấp hơn các ô có lời vài px (`.nt-lyric` cao cố định) — thấy rõ ở tab guitar, áp dụng cho mọi app.
- Bài mẫu "Thang âm blues — vị trí 2" ở app guitar / pianica / organ / tranh đổi tên **"Thang âm blues giọng Sol"** ("vị trí 2" là cách gọi riêng của kèn); máy đã có bài thì đổi theo một lần (`renameSamples()` trong `db.ts`, trừ khi người dùng đã tự sửa tên). App harmonica giữ tên cũ.

### 6.6. Ảnh Google Play, trang giới thiệu, vòng xoay tải trang (04/12)
- Chụp lại toàn bộ ảnh Google Play của 7 app (6 ảnh × tiếng Việt + tiếng Anh) và 21 × 2 ảnh trang giới thiệu, để có nút "Giai điệu", thanh Tự cuộn / Theo dõi kiểu mới, thanh điều hướng sáng đúng mục, số phím guitar không bị che. Script: `scripts/store-shots.mjs` (cách chạy ở đầu file).
- Bản tiếng Anh: ô "Xem cho đàn" ghi "✨ Best fit (auto)" thay cho "Auto-pick the best fit" (bị cắt chữ ở khổ 360px).
- Vòng xoay tải trang đã kiểm ở mạng giả lập chậm: 0,15 giây chưa hiện, 0,6 giây hiện, mục điều hướng sáng đúng.
- Không còn việc dở trong danh sách bàn giao; lần sau muốn làm thêm thì bắt đầu một đợt rà mới.

### 6.7. Rà trang Thêm / Sửa bài, Nhập bài, Cài đặt ở 6 app (04/12)
- Thêm bài: ô bàn phím tab chỉ áp kiểu nút cho nút con trực tiếp (`.keypad > button`) — trước đó cần đàn guitar, đàn tranh, bàn phím pianica trong thanh nút bị tô thành nút trắng, ô guitar không đọc được.
- Ví dụ trong ô tab trống ghi theo đúng nhạc cụ đang chọn (câu "Happy birthday" chuyển bằng `rekeyBody`), không còn ví dụ số lỗ harmonica ở mọi app.
- Nút "nhấn ↑" (đàn tranh) và "nắn ↑ / nắn ↓" (đàn bầu) chuyển từ trong phần "Cách ghi" ra thanh nút, cạnh `:2`. Câu "… này không có nốt đó" dùng `BRAND.noun`.
- Sơ đồ đàn tranh có khung `.tranh-box` (`min-width: 0`): trong thanh nút flex / grid, 17–22 dây không còn đẩy cả trang rộng ra ngang (lỗi do đợt 6.5 thêm thẻ bọc).
- Nhập bài → Dán tab ở 6 app không phải harmonica: tab dán vẫn là tab harmonica (trên mạng nhiều nhất), app nói rõ điều đó, có ô "Chuyển sang" (mặc định loại đàn trong Cài đặt) và lưu bài đã chuyển sang nhạc cụ của app. Tên trong menu Chia sẻ lấy từ `BRAND.short` (trước ghi cứng "Harp Tab" ở mọi app).
- Bản tiếng Anh: 3 ví dụ nhiều dòng (dán hợp âm, dán tab) hiện chữ "\n" thay vì xuống dòng — đã sửa trong `i18n.en.ts`.
- Máy tính: ô beat trên thanh phát rộng tới 17rem, đủ chỗ cho "Tự chọn theo bài (Valse 3/4)".
- Đã rà Cài đặt và các thẻ Nhập bài khác (File nhạc, Quét nhạc, Bản thu) ở 6 app: không tràn ngang, không còn chữ riêng của harmonica.
- Còn có thể làm: thanh Theo dõi (`.follow-bar`) mới một hàng, chưa xếp hai hàng như thanh phát / thanh Tự cuộn; các thẻ luyện tập ở trang Học dùng chung một biểu tượng.

### 6.8. Xuất file .txt, chép tab (04/12)
- Trang bài → "⋯" → **Xuất file .txt** (cả 7 app): `lib/tabTxt.ts` (`songToText`, `downloadText`). File gồm tên bài, tác giả, dòng nhạc cụ · vị trí · giọng · nhịp · bpm · capo, rồi tab đúng như lưu trong `body` (bài lời + hợp âm thì xuất `sheet`), ghi chú của bài, và chú thích những ký hiệu có trong bài (`:2`, `r`, `3.0` của guitar, `-4` của kèn diatonic).
- Xuất bản **đang xem** (`song`, kể cả khi chọn "Xem cho đàn" khác), không phải `original`. Tên đoạn / tên bài / ghi chú của bài mẫu dịch qua `tl()` như trên màn hình.
- File có BOM UTF-8 và xuống dòng CRLF (`txtFileContent`) để Notepad đời cũ hiện đúng tiếng Việt. Phần tab dán lại vào "Nhập bài → Dán tab" vẫn đọc được (có test).
- "⋯" → **Chép tab**: chép đúng nội dung đó (không BOM, xuống dòng `
`) vào bộ nhớ tạm. Trình duyệt từ chối thì hiện hộp `ManualCopyDialog` (dùng chung với "Chép link bài" khi không chia sẻ được) để người dùng tự chọn và chép.

---

## 7. HƯỚNG DẪN DÀNH CHO LẬP TRÌNH VIÊN / AGENT TIẾP THEO

- **Chạy kiểm tra kiểu dữ liệu**:
  ```bash
  cmd /c npm run typecheck
  ```
- **Chạy toàn bộ unit & smoke tests**:
  ```bash
  cmd /c npm test
  ```
- **Chạy môi trường phát triển (Dev server)**:
  ```bash
  cmd /c npm run dev
  ```
- **Lưu ý trên môi trường Windows**: Do PowerShell Execution Policy có thể hạn chế thực thi script `.ps1`, hãy luôn gọi các lệnh qua `cmd /c npm ...` hoặc `npm.cmd ...`.
- **Nguyên tắc đóng góp code**:
  - Không phá vỡ tương thích của 7 app: khi sửa các component dùng chung (`TabView`, `SongView`, `SongNotes`...), luôn chạy lại smoke test (`src/test/app-*.test.tsx`).
  - Bài mẫu thêm mới phải tuân thủ nghiêm ngặt quy tắc phách nhịp trong `samples.test.ts` (tổng số phách phải khớp với số đo ô nhịp và nhịp lấy đà).
  - **Song ngữ Việt / Anh** (`src/lib/i18n.ts`, từ điển `src/lib/i18n.en.ts`): mọi chữ hiển thị viết tiếng Việt trong `t('...')`; câu tiếng Việt chính là khoá tra từ điển. Tham số theo vị trí: `t('Đã xoá {0} bài', n)`; trong bản dịch có thể dùng `{0|song|songs}` cho số ít / số nhiều. Thêm chữ mới thì bọc `t()` **và** thêm dòng vào `i18n.en.ts` (thiếu thì bản English hiện nguyên tiếng Việt). Ngôn ngữ chọn lúc mở app (đã chọn trong Cài đặt → theo máy: có tiếng Việt hoặc múi giờ Việt Nam thì tiếng Việt, còn lại English); đổi ngôn ngữ thì tải lại trang. Khi chạy test luôn là tiếng Việt. Không so sánh với chữ đã dịch (ví dụ `BRAND.verb === 'thổi'`) — dùng cờ như `IS_BLOWN_APP`. Nội dung dài (bài học, lick, tên / tác giả / ghi chú bài mẫu, tên đoạn trong tab) dịch riêng bằng `tl()` (`src/lib/i18nData.ts`), từ điển khoá bằng mã băm câu tiếng Việt ở `src/data/en/dataEn.ts`; bài mẫu đã lưu trong máy được dịch lúc đọc ra (hook `reading` của Dexie trong `db.ts`), câu người dùng đã sửa thì giữ nguyên. Sửa / thêm nội dung bài học thì chạy `node scripts/i18n-data.mjs missing` để xem câu chưa dịch, rồi `node scripts/i18n-data.mjs build <file.json>` (JSON `[{ "vi": "...", "en": "..." }]`). Trang Google Play (`store/<app>/listing.en.md`, ảnh `screenshots-en/`) và landing (`landing/index.html`) **đã song ngữ**. Kiểm bản English bằng hồ sơ trình duyệt mới (`localStorage['sotab-lang']='en'`), vì lỗi lần đầu mở app không lộ ra trên máy đã có dữ liệu.
- **Quy ước giao diện** (`src/styles/app.css`, một file CSS chung):
  - Kiểm mọi thay đổi ở khổ điện thoại **375px và 360px**, giao diện sáng + tối, và khổ máy tính ≥ 900px (thanh điều hướng thành thanh bên rộng 200px).
  - Thanh nổi ở đáy trang bài (thanh phát `.playerbar`, `.autoscroll-bar`, `.follow-bar`): cùng mép dưới `calc(var(--nav-h) + env(safe-area-inset-bottom) + 8px)` (máy tính: `16px`), lề 16px, kiểu kính mờ `var(--glass)`. Thêm thanh nổi mới thì theo đúng quy ước này để không lệch.
  - Nút ▶ tròn màu cam (`.pb-play`) chỉ dùng cho **phát nhạc**; hành động khác dùng nút có chữ.
  - Thêm trang con mới thì thêm đường dẫn vào `navSection()` (`src/App.tsx`) để thanh điều hướng sáng đúng mục.
- **Deploy**: push lên `main` là tự deploy (GitHub Actions): Cloudflare Pages → harptabs.pages.dev (và 6 app còn lại), Worker AI, APK Android → GitHub Releases. Kiểm deploy xong bằng cách tìm một class / chuỗi mới trong file `assets/index-*.css` hoặc `index-*.js` của trang đang chạy. Repo phải để **public** (nút "Tải APK" ở landing đọc GitHub Releases không cần đăng nhập). Khoá ký APK nằm **ngoài repo** — không commit.
- **Dev server nhiều app**: cấu hình sẵn trong `.claude/launch.json` (`harptabs-dev` cổng 5173, `recorder-dev` 5174 … `organ-dev` 5179, `landing-dev` 5181).
