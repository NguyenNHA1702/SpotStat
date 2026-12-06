<div align="center">

# SpotStats

**Thống kê Spotify trọn đời, Phân tích Hành vi Nghe & Mix Playlist Studio theo Mood/Waveform**

[![Electron](https://img.shields.io/badge/Electron-35-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

[English](./README.md) • [Tiếng Việt](./README.vi.md)

</div>

---

## Tổng quan

**SpotStats** là ứng dụng desktop chạy cục bộ (local-first) dành cho người dùng Spotify muốn kiểm soát và phân tích sâu dữ liệu nghe nhạc của mình. Thay vì phải đợi cuối năm mới có một bản tóm tắt tĩnh, SpotStats kết hợp **Extended Streaming History** (`Streaming_History_Audio_*.json`) với **đồng bộ nền tự động** qua Spotify Web API (`Recently Played`), biến toàn bộ lịch sử nghe nhiều năm thành biểu đồ tương tác, phân tích hành vi skip, đo sóng âm thanh và công cụ mix playlist thông minh.

> **Lưu ý ngôn ngữ:** Giao diện hiện tại mặc định là **Tiếng Việt**. Phiên bản hỗ trợ **Tiếng Anh (i18n)** đang nằm trong lộ trình cập nhật tiếp theo.

---

## Mục lục

- [Tính năng chính](#tính-năng-chính)
- [Cách chấm điểm Mood & Phân tích Sóng âm](#cách-chấm-điểm-mood--phân-tích-sóng-âm)
- [Kiến trúc & Công nghệ](#kiến-trúc--công-nghệ)
- [Cài đặt & Sử dụng](#cài-đặt--sử-dụng)
- [Dữ liệu cục bộ & Quyền riêng tư](#dữ-liệu-cục-bộ--quyền-riêng-tư)
- [Lộ trình phát triển](#lộ-trình-phát-triển)
- [Miễn trừ trách nhiệm](#miễn-trừ-trách-nhiệm)

---

## Tính năng chính

| Phân hệ | Chức năng chi tiết |
| :--- | :--- |
| **Top Tracks & Top Artists** | Xếp hạng theo **Tổng phút nghe**, **Số lượt phát** hoặc **Số bài độc nhất** qua các mốc `4 Tuần`, `6 Tháng`, `1 Năm`, `Full Time` và **từng năm riêng lẻ**, kèm lịch sử thứ hạng (`4T / 6T / 1N / LT`) và tăng trưởng YoY. |
| **Chi tiết Bài hát & Nghệ sĩ** | Biểu đồ biến động theo **Năm / Tháng / Ngày** gồm thời gian nghe, lượt phát, **Tỉ lệ Skip (`%`)** và **mức tăng/giảm skip & phút nghe so với kỳ trước**. Hỗ trợ **gán Tag cá nhân** (vd: `pop metal`, `cày game`) và **chỉnh Mood riêng**. |
| **Mix Playlist Studio** | Trộn nhạc từ **Liked Songs**, **Top Tracks** và **nhiều Playlist** (có thể mở vào từng list để **chọn từng bài lẻ hoặc chọn theo khoảng**). Lọc theo **đa Tag thể loại (`OR` / `AND`)** và **Skip kép (`All-Time` vs `90 ngày`)**. Điều phối thứ tự theo **Luồng Mood** (`Tự do`, `Liên tục mượt`, `Sóng Cao-Trầm`, `Xen Cao/Trầm`) với đồ thị **Đường cong Mood SVG** tương tác. |
| **Phân tích Playlist & Queue** | Ghim playlist lên đầu, **chấm điểm Tempo / Mood Playlist (`0–100`)**, đồ thị biến động (`Giờ nghe`, `Lượt nghe`, `Bài đã thêm / xóa`), chọn nhanh bằng `Shift+Click` hoặc nhập khoảng để phát ngay / nối Queue. |
| **Bar Chart Race 60fps** | Biểu đồ đua thứ hạng vẽ trên Canvas mượt mà (`Line + Bar`, chế độ tích lũy & xu hướng 6 tháng, tốc độ `0.25x–4x`) cho **Nghệ sĩ**, **Bài hát** và **Thể loại**. |
| **Recap Story Mode** | Bộ slide thiết kế riêng cho từng mốc thời gian, bổ sung thống kê **Hành vi Skip** (`All-Time` vs `90d`, bài hay skip nhất & nghe trọn vẹn nhất), **Best High Tempo Song**, **Best Chill Song**, biến động nghệ sĩ đa năm và xuất ảnh poster chia sẻ. |

---

## Cách chấm điểm Mood & Phân tích Sóng âm

Do Spotify hạn chế `/v1/audio-features` và `/v1/audio-analysis` (`403 Forbidden`) với các app ở Development Mode, SpotStats sử dụng cơ chế **chấm điểm lai chạy cục bộ** (thang năng lượng `8–98`):

1. **Chỉnh thủ công (Ưu tiên 100%):** Bất kỳ Mood (`Cao trào` / `Nhịp tươi` / `Trầm lắng`) hoặc mức năng lượng (`8–98`) nào bạn tự gán trong **Chi tiết bài hát** hay trực tiếp trên **Mix Studio** luôn được ưu tiên tuyệt đối.
2. **Đo Sóng âm 30s Preview + Deezer Gain (Dùng cho mọi tài khoản):** Tải audio preview 30s công khai (Deezer / iTunes fallback) ở tiến trình Electron và giải mã PCM bằng `AudioContext.decodeAudioData` để đo:
   - **BPM ước lượng** (tự tương quan đường bao nhịp - onset envelope)
   - **Độ lớn âm thanh** (`Deezer ReplayGain dB` / `RMS dBFS`)
   - **Độ nén động (`Crest Factor`)** & **Độ sáng/gắt sóng âm (`Zero-Crossing Rate`)**
   - Kết quả được lưu cache vĩnh viễn vào `track-audio-cache.json`.
3. **Tag thể loại & Tag cá nhân:** Gộp genre từ nghệ sĩ cùng các tag bạn tự gán (như `pop metal`), có trọng số chống việc tag `pop` chung chung kéo tụt điểm các dòng nhạc mạnh.
4. **Từ khóa hình thức nhạc & Metadata:** Nhận diện dạng bài phổ quát (`acoustic`, `ballad`, `piano`, `lofi`, `softer`, `remix`, `instrumental`...), thời lượng và mức độ nghe trọn bài.

> Điểm Mood được ước lượng ở mức **tương đối** và có thể bấm chỉnh trực tiếp trên từng bài bất cứ lúc nào.

---

## Kiến trúc & Công nghệ

```text
spotstats/
├── electron/
│   ├── main.ts            # Cửa sổ Electron, tray, OAuth PKCE server, IPC, tải audio/genre
│   ├── preload.ts         # Giao tiếp contextBridge an toàn (window.spotifyBridge)
│   └── historyStore.ts    # Đọc lịch sử JSON, cache WeakMap, tính stats theo mốc/năm/tháng/ngày
├── src/
│   ├── App.tsx            # Giao diện chính, chấm điểm Tempo Playlist, Range Queue
│   ├── components/
│   │   ├── QueueMixerModal.tsx   # Mix Studio: đa nguồn, chọn bài lẻ/khoảng, mood flow, skip kép
│   │   ├── InspectorModal.tsx    # Chi tiết bài/nghệ sĩ: Năm/Tháng/Ngày + Skip Delta + Tag cá nhân
│   │   ├── StoryMode.tsx         # Recap Story theo mốc + Skip & Best High Tempo / Chill Song
│   │   ├── BarChartRace.tsx      # Biểu đồ đua 60fps trên Canvas
│   │   ├── DataSyncPanel.tsx     # Import/Export JSON lịch sử & cấu hình auto-sync
│   │   └── ...                   # PlayerBar, LyricsView, MiniMode, ThemeSettingsPanel
│   └── lib/
│       ├── mixAnalysis.ts        # Thuật toán lọc đa tag, skip kép, chấm điểm & sắp xếp Mood
│       ├── audioWaveform.ts      # Phân tích PCM Web Audio (BPM, RMS dBFS, Crest, ZCR)
│       ├── userTrackMeta.ts      # Lưu trữ tag cá nhân & mood tự chỉnh
│       ├── spotifyApi.ts         # Client Spotify Web API kèm tự động refresh token
│       └── spotifyAuth.ts        # Xử lý luồng OAuth 2.0 PKCE
└── docs/                  # Ghi chú kiến trúc nội bộ
```

---

## Cài đặt & Sử dụng

### Yêu cầu

- **Node.js** `18+` và `npm`
- Tài khoản **Spotify** (cần **Premium** để điều khiển phát nhạc & thêm Queue qua API)
- Một **Spotify Developer App** tạo tại [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard)

### 1. Cấu hình Spotify Developer App

Trong phần cài đặt app trên Spotify Dashboard, thêm chính xác Redirect URI sau:

```text
http://127.0.0.1:43821/callback
```

### 2. Cài đặt & Chạy chế độ Dev

```bash
npm install
npm run dev
```

### 3. Đóng gói file chạy Windows

Xuất file chạy tại `release/win-unpacked/SpotStats.exe`:

```bash
npm run build:exe
```

---

## Dữ liệu cục bộ & Quyền riêng tư

Toàn bộ lịch sử nghe, token và cache đều được lưu **100% cục bộ** trên máy tại `%APPDATA%\spotify-recap`:

| Tệp | Vai trò |
| :--- | :--- |
| `history.json` | Lịch sử nghe tổng hợp (Extended Streaming History + Auto-Sync) |
| `auth.json` | Token OAuth được mã hóa bằng `Electron safeStorage` |
| `track-audio-cache.json` | Cache thông số sóng âm 30s (`BPM`, `RMS dBFS`, `Crest`, `ZCR`, `Gain dB`) |
| `artist-genres.json` | Cache tag thể loại của nghệ sĩ |
| `theme.json` / `config.json` | Giao diện, CSS tùy chỉnh, Client ID & cấu hình chạy nền |

---

## Lộ trình phát triển

- [ ] **Hỗ trợ giao diện Tiếng Anh & i18n** (chuyển đổi linh hoạt `VI / EN`)
- [ ] **Bản cài đặt NSIS / Installer** song song với bản unpacked
- [ ] **Phím tắt tùy chỉnh** cho Mix Studio & trình phát nhạc

---

## Miễn trừ trách nhiệm

SpotStats là công cụ cá nhân độc lập, phi thương mại và không trực thuộc, không được bảo trợ hoặc xác nhận bởi **Spotify AB**.
