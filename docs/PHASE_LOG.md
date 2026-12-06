# Phase Log — Spotify Recap

## Phase 1: Project Setup, Electron Shell & Spotify OAuth PKCE — [DONE]
**Ngày thực hiện:** 2026-12-03

### Đã hoàn thành
- Khởi tạo project Electron + Vite 6 + React 19 + TypeScript + Tailwind CSS v4 tại `C:\Users\brave\.gemini\antigravity\scratch\spotify-recap`.
- Xây dựng Electron Main Process (`electron/main.ts`) & Preload Bridge (`electron/preload.ts`):
  - Local OAuth callback server trên `http://127.0.0.1:43821/callback`.
  - Lưu `clientId` (`config.json`) và mã hóa token (`auth.json` qua `safeStorage`).
- Xây dựng PKCE Auth (`src/lib/spotifyAuth.ts`) và API client tự refresh token (`src/lib/spotifyApi.ts`).
- Xây dựng giao diện Phase 1 (`src/App.tsx`):
  - Hướng dẫn tạo Spotify App & copy Redirect URI `http://127.0.0.1:43821/callback`.
  - Form nhập `Client ID` và nút đăng nhập Spotify.
  - Màn hình Profile sau khi đăng nhập thành công (hiển thị avatar, tên, gói Premium, đường dẫn `userData`).
- Thiết lập CSS Variables nền tảng trong `src/index.css` để chuẩn bị cho Theme Presets & Custom CSS ở Phase 5.

### Hướng dẫn cho Chat tiếp theo (Phase 3)
*(Phase 2 đã hoàn tất — xem bên dưới)*

---

## Phase 2: JSON History Parser, Local DB & Auto-Sync — [DONE]
**Ngày thực hiện:** 2026-12-03

### Đã hoàn thành
- Tạo `electron/historyStore.ts`:
  - Parse nhiều file `Streaming_History_Audio_*.json` (`parseSpotifyJsonEntries`).
  - Deduplicate & Merge thông minh (`mergeHistoryRecords`) theo `(trackUri | trackName::artistName, tsMs)` với dung sai `15_000ms`: tự động chèn bù các ngày bị thiếu khi import lại JSON, bỏ qua bản ghi trùng, và tự động nâng cấp bản ghi `api` lên `json` khi có dữ liệu JSON chi tiết hơn.
  - Tính toán thống kê tổng hợp (`computeHistoryStats`: tổng phút nghe, tổng lượt phát, nghệ sĩ/bài hát duy nhất, khoảng thời gian, Top 10 Artists & Tracks).
- Mở rộng IPC trong `electron/main.ts` & `electron/preload.ts`: `pickHistoryFiles`, `importHistoryFiles`, `loadHistory`, `appendRecentHistory`, `clearHistory`.
- Thêm `fetchRecentlyPlayed` trong `src/lib/spotifyApi.ts` gọi `/me/player/recently-played?limit=50`.
- Xây dựng `src/components/DataSyncPanel.tsx` và gắn vào `src/App.tsx`:
  - Tự động sync `recently-played` khi mở app.
  - Nút Import nhiều file JSON cùng lúc, KPI cards, Top Artists từ DB local và danh sách 8 bài nghe gần nhất.

### Hướng dẫn cho Chat tiếp theo (Phase 4)
*(Phase 3 đã hoàn tất — xem bên dưới)*

---

## Phase 3: Spotify-Style 3-Panel UI, Story Mode, Explosion FX, Bar Chart Race & Mini Player — [DONE]
**Ngày thực hiện:** 2026-12-03

### Đã hoàn thành
- **Thiết kế lại toàn bộ giao diện theo layout Spotify Desktop 3-panel** (tham khảo trực tiếp Spicetify UI của user):
  - Top bar có thanh tìm kiếm lọc nhanh bài hát/nghệ sĩ/thể loại + User pill + Logout.
  - Left Sidebar (`Your Recap` + danh sách Playlists của user).
  - Center Main Stage với Hero Gradient Banner, nút Play lớn màu `#ff4d8d`, bộ lọc `4 Tuần / 6 Tháng / 1 Năm`, và bảng Top Tracks mật độ cao (click bài để phát ngay).
  - Right Inspector Panel (`Now Playing` + `About the artist`).
  - **Persistent Bottom `PlayerBar` (`src/components/PlayerBar.tsx`):** Play/Pause, Next/Prev, thanh tua (seek), chỉnh âm lượng, tên thiết bị đang phát, poll trạng thái mỗi 5s.
- **Explosion UI Animation (`src/components/ExplosionBurst.tsx`):** Hiệu ứng nổ hạt radial + vòng shockwave khi mở/chuyển slide Story Mode hoặc bấm nút Burst.
- **Story Mode (`src/components/StoryMode.tsx`):** 5 slide Wrapped (Listener Persona, Top 5 Artists, Top 5 Tracks click-to-play, Local History Stats, Shareable Recap Poster + xuất ảnh PNG bằng `html-to-image`).
- **Bar Chart Race (`src/components/BarChartRace.tsx` + `computeRaceData` trong `electron/historyStore.ts`):** Đua cột tích lũy theo từng tháng (`YYYY-MM`) cho Top Artists & Top Tracks, có Play/Pause, Reset, tốc độ `1x/2x/4x`, thanh tua timeline.

## Phase 4 & 5: Stat-Heavy Analytics, Playlist Bulk/Recommend & Theme/Custom CSS — [DONE]
**Ngày thực hiện:** 2026-12-03

### Đã hoàn thành
- **Loại bỏ cột Popularity**, thay bằng **thống kê cá nhân chuyên sâu** từ `historyStore.ts`:
  - Cho từng **Bài hát** & **Nghệ sĩ**: `Số lượt nghe` / `Số bài đã nghe`, `Tổng phút nghe`, `Nghe từ ngày nào`, `Lần cuối nghe (bao nhiêu ngày trước)`.
  - Bảng `Top Tracks` & `Top Artists` dùng semantic `<table>` với `aria-sort` và sắp xếp bằng `Intl.Collator` / numeric sorting.
  - Bổ sung **Khung giờ nghe nhạc 24h**, **Listening Streak** (hiện tại & dài nhất), **Top Day**, **Skip Rate** trong `DataSyncPanel.tsx`.
- **Quản lý Playlist & Recommend (`src/lib/spotifyApi.ts`, `src/App.tsx`):**
  - Click vào bất kỳ Playlist nào ở sidebar để xem danh sách bài hát thật (hỗ trợ cả `tracks` và `items` của Spotify 2026 API).
  - Tick chọn nhiều bài → **Bulk Action Bar** để thêm hàng loạt vào Playlist có sẵn hoặc tạo Playlist mới.
  - **Gợi ý nhạc hợp gu** (`fetchSmartRecommendations` qua Spotify Search API).
  - Fix lỗi `NO_ACTIVE_DEVICE` bằng cách kiểm tra `/me/player/devices` trước khi phát và báo thông điệp tiếng Việt rõ ràng.
- **Theme Presets & Custom CSS Editor (`src/components/ThemeSettingsPanel.tsx`):**
  - 5 Theme có sẵn + ô nhập **Custom CSS** live-preview, lưu bền vững vào `userData/theme.json`.

### Backlog các Phase sau
- **Phase 3:** Story Mode, **Explosion Animation Component** (theo yêu cầu user), **Bar Chart Race** (Artists / Tracks / Genres theo tháng/năm), **Mini Player** (Spotify Connect Playback API), Export PNG (`html-to-image`).
- **Phase 4:** Quản lý Playlist (tick chọn nhiều bài → add hàng loạt vào playlist cũ hoặc tạo playlist mới) + **Recommend nhạc** (Last.fm Similar API + Spotify Search API).
- **Phase 5:** Theme Presets (Recap 2026 + vài theme nổi bật) + **Custom CSS Editor** live-preview.
