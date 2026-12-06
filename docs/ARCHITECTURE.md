# Spotify Recap Desktop App — Architecture & Handoff Guide

> Tài liệu này được tạo để các chat/phase tiếp theo nắm được ngay cấu trúc dự án, các quyết định kỹ thuật, IPC contracts và quy ước code mà không cần đọc lại toàn bộ lịch sử.

## 1. Tech Stack & Môi trường
- **Runtime:** Electron 35 + Node.js (`v20.19.6`)
- **Frontend:** React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Framer Motion + Lucide Icons
- **Chế độ chạy:** `npm run dev` (khởi động Vite trên `http://127.0.0.1:5173` + biên dịch Electron + mở cửa sổ app)
- **Build kiểm tra:** `npm run build` (chạy `tsc --noEmit`, `vite build`, và `tsc -p tsconfig.electron.json`)

## 2. Cấu trúc thư mục
```
spotify-recap/
├── docs/
│   ├── ARCHITECTURE.md         # File này: kiến trúc, IPC, conventions
│   └── PHASE_LOG.md            # Nhật ký hoàn thành từng phase & backlog cho phase sau
├── electron/
│   ├── main.ts                 # Main process: BrowserWindow, OAuth HTTP server, safeStorage
│   └── preload.ts              # contextBridge -> window.spotifyBridge
├── src/
│   ├── lib/
│   │   ├── spotifyAuth.ts      # PKCE code_verifier/challenge, buildAuthUrl, exchange & refresh token
│   │   └── spotifyApi.ts       # spotifyFetch (auto-refresh token), fetchCurrentUser
│   ├── types/
│   │   └── spotify.ts          # SpotifyUser, AuthTokens, AppConfig, SpotifyBridge
│   ├── App.tsx                 # Shell UI (Phase 1: Setup Client ID + Connect + Profile Card)
│   ├── index.css               # Tailwind v4 + CSS Variables (--bg-primary, --accent-primary, ...)
│   └── main.tsx
├── index.html
├── package.json
├── tsconfig.json               # Renderer TS config (noEmit)
├── tsconfig.electron.json      # Electron Main/Preload TS config -> dist-electron/
└── vite.config.ts              # Host 127.0.0.1:5173
```

## 3. Spotify OAuth 2.0 PKCE & Electron IPC
- **Redirect URI cố định:** `http://127.0.0.1:43821/callback` (Spotify từ 2025 yêu cầu `127.0.0.1`, không dùng `localhost` cho HTTP).
- **Luồng đăng nhập:**
  1. Renderer gọi `buildSpotifyAuthUrl(clientId)` để tạo `codeVerifier`, `codeChallenge` (S256), `state`.
  2. Renderer gọi `window.spotifyBridge.startOAuth(authUrl)`.
  3. Main process mở HTTP server tạm tại `127.0.0.1:43821` và mở trình duyệt mặc định (`shell.openExternal`).
  4. Khi Spotify redirect về `/callback?code=...&state=...`, Main process đóng server tạm, focus lại cửa sổ app và trả `{ code, state, error }` về Renderer.
  5. Renderer đổi `code` lấy `AuthTokens` qua `exchangeCodeForTokens` và lưu xuống `userData/auth.json` (mã hóa bằng `electron.safeStorage` nếu hệ điều hành hỗ trợ).
- **Scopes đã xin sẵn cho các Phase sau:**
  `user-read-private`, `user-read-email`, `user-top-read`, `user-read-recently-played`, `user-read-playback-state`, `user-modify-playback-state`, `playlist-read-private`, `playlist-modify-public`, `playlist-modify-private`.

## 4. Lưu trữ dữ liệu Local (`app.getPath('userData')`)
- `config.json`: `{ clientId: string }`
- `auth.json`: `{ encrypted: string }` (hoặc `{ plain: AuthTokens }` nếu `safeStorage` không khả dụng)
- *(Dự kiến Phase 2)*: `history.db` (hoặc `history.json` / SQLite) lưu lịch sử nghe nhạc hợp nhất từ `Extended Streaming History` JSON + `recently-played` API, deduplicate theo `(timestamp, track_uri)` với dung sai vài giây khi khớp giữa JSON và API.

## 5. Ràng buộc Spotify Web API (2026) cần nhớ cho Phase 2–5
- **Development Mode:** Yêu cầu chủ app có Spotify Premium (tối đa 5 users).
- **Endpoints bị khóa (403):** `/v1/audio-features`, `/v1/audio-analysis`, `/v1/recommendations`, `/v1/artists/{id}/related-artists`.
- **Giải pháp thay thế cho Recommend (Phase 4):** Dùng **Last.fm API (`track.getSimilar` / `artist.getSimilar`)** kết hợp **`GET /v1/search` của Spotify**.
- **UI/Theme & Animation (Phase 3 & 5):**
  - Toàn bộ màu/bo góc dùng CSS Variables trong `src/index.css` để Phase 5 dễ dàng áp Theme Presets và **Custom CSS Editor**.
  - Phase 3 cần có **Explosion UI animation component** (hiệu ứng nổ hạt/cards/element khi chuyển cảnh hoặc tương tác trong Story Mode) và **Bar Chart Race** (Artists, Tracks, Genres theo timeline).
