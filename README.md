<div align="center">

# SpotStats

**Personal Spotify Analytics, Lifetime Listening History & Mood-Aware Mix Studio**

[![Electron](https://img.shields.io/badge/Electron-35-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

[English](./README.md) • [Tiếng Việt](./README.vi.md)

</div>

---

## Overview

**SpotStats** is a local-first desktop analytics & playlist engineering tool for Spotify. Instead of waiting once a year for a static summary, SpotStats combines your **Extended Streaming History** (`Streaming_History_Audio_*.json`) with continuous **background auto-sync** via Spotify Web API (`Recently Played`), turning years of raw listening logs into interactive charts, skip diagnostics, waveform-based mood analysis, and smart queue mixing.

> **Language Note:** The current desktop UI is in **Vietnamese**. Full **English UI & i18n localization** is on the roadmap.

---

## Table of Contents

- [Core Features](#core-features)
- [How Mood & Waveform Analysis Works](#how-mood--waveform-analysis-works)
- [Tech Stack & Architecture](#tech-stack--architecture)
- [Getting Started](#getting-started)
- [Local Data & Privacy](#local-data--privacy)
- [Roadmap](#roadmap)
- [Disclaimer](#disclaimer)

---

## Core Features

| Module | Capabilities |
| :--- | :--- |
| **Top Tracks & Top Artists** | Rank by **Total Minutes**, **Play Count**, or **Unique Tracks** across `4 Weeks`, `6 Months`, `1 Year`, `Full Time`, and **individual years**, with cross-period rank badges (`4W / 6M / 1Y / LT`) and YoY deltas. |
| **Track & Artist Inspector** | Drill down by **Year / Month / Day** with listening time, play count, **Skip Rate (`%`)**, and **period-over-period skip & minute deltas**. Includes **custom personal tags** (e.g. `pop metal`, `late night`) and **manual mood/energy overrides**. |
| **Mix Playlist Studio** | Combine **Liked Songs**, **Top Tracks**, and **multiple Playlists** (with inside-list **individual track & range selection**). Filter by **Multi-Tag Genre Cloud (`OR` / `AND`)** and **Dual Skip Rate (`All-Time` vs `90d`)**. Shape track order with **Mood Flow Modes** (`Free`, `Smooth Continuous`, `Wave Peak-Valley`, `High/Chill Contrast`) and an interactive **SVG Mood Energy Curve**. |
| **Playlist Analytics & Queue** | Pinned playlists, **Playlist Tempo / Mood Score (`0–100`)**, growth/diff graph (`Hours`, `Plays`, `Added / Removed` snapshot tracking), and `Shift+Click` / numeric range selection for instant playback or batch queueing. |
| **60fps Bar Chart Race** | Canvas-rendered Bar Chart Race (`Line + Bar`, cumulative & 6-month trend, `0.25x–4x` playback speeds) across **Artists**, **Tracks**, and **Genres**. |
| **Recap Story Mode** | Tailored slide decks per time range featuring **Skip Behavior** (`All-Time` vs `90d` tendency, most skipped & most loyal tracks), **Best High Tempo Song**, **Best Chill Song**, multi-year artist shifts, and exportable share posters. |

---

## How Mood & Waveform Analysis Works

Because Spotify restricts `/v1/audio-features` and `/v1/audio-analysis` (`403 Forbidden`) for Development Mode apps, SpotStats uses a transparent, **local-first hybrid scorer** (`8–98` energy scale):

1. **Manual Override (100% Priority):** Any Mood (`Peak` / `Mid` / `Chill`) or energy slider (`8–98`) you set in **Track Inspector** or inline in **Mix Studio** always takes precedence.
2. **30s Preview Audio Waveform + Deezer Gain (Account-Agnostic):** Fetches public 30s audio previews (Deezer / iTunes fallback) in Electron main and decodes PCM data via Chromium's `AudioContext.decodeAudioData` to measure:
   - **Estimated BPM** (onset-envelope autocorrelation)
   - **Loudness** (`Deezer ReplayGain dB` / `RMS dBFS`)
   - **Dynamic Crest Factor** & **Zero-Crossing Rate** (signal brightness/distortion)
   - Results are cached permanently in `track-audio-cache.json`.
3. **Genre Tags & Custom Tags:** Aggregates Spotify/iTunes artist genres + your personal tags (such as `pop metal`), weighted so generic `pop` tags do not dilute heavier genres.
4. **Universal Form Cues & Metadata:** Recognizes musical-form cues (`acoustic`, `ballad`, `piano`, `lofi`, `softer`, `remix`, `instrumental`, etc.), track duration, and completion ratio.

> Mood scores are **approximate** by design and can be adjusted inline on any track at any time.

---

## Tech Stack & Architecture

```text
spotstats/
├── electron/
│   ├── main.ts            # Electron window, tray, OAuth PKCE server, IPC, audio/genre fetchers
│   ├── preload.ts         # Typed contextBridge API (window.spotifyBridge)
│   └── historyStore.ts    # Streaming history parser, WeakMap cache, period/yearly/race stats
├── src/
│   ├── App.tsx            # Main dashboard, Playlist Tempo Score, Range Queue, state orchestration
│   ├── components/
│   │   ├── QueueMixerModal.tsx   # Mix Studio: multi-source, range picker, mood flow, dual skip
│   │   ├── InspectorModal.tsx    # Track/Artist detail: Year/Month/Day + Skip Delta + Custom Tags
│   │   ├── StoryMode.tsx         # Period-specific Recap decks + Skip & High-Tempo/Chill highlights
│   │   ├── BarChartRace.tsx      # 60fps Canvas Bar + Line Chart Race
│   │   ├── DataSyncPanel.tsx     # JSON history import, export & background sync controls
│   │   └── ...                   # PlayerBar, LyricsView, MiniMode, ThemeSettingsPanel
│   └── lib/
│       ├── mixAnalysis.ts        # Multi-tag, dual skip, mood scoring & flow ordering algorithms
│       ├── audioWaveform.ts      # Web Audio PCM analyzer (BPM, RMS dBFS, Crest, ZCR)
│       ├── userTrackMeta.ts      # Persistent personal tags & manual mood overrides
│       ├── spotifyApi.ts         # Spotify Web API client with token refresh
│       └── spotifyAuth.ts        # OAuth 2.0 PKCE helpers
└── docs/                  # Internal architecture & phase logs
```

---

## Getting Started

### Prerequisites

- **Node.js** `18+` and `npm`
- A **Spotify Account** (Premium required for remote playback/queue control via Web API)
- A **Spotify Developer App** created at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard)

### 1. Configure Spotify Developer App

In your Spotify Dashboard app settings, add this exact Redirect URI:

```text
http://127.0.0.1:43821/callback
```

### 2. Install & Run in Development

```bash
npm install
npm run dev
```

### 3. Build Windows Executable

Produces `release/win-unpacked/SpotStats.exe`:

```bash
npm run build:exe
```

---

## Local Data & Privacy

All listening history, OAuth tokens, and caches stay **100% local** on your machine under `%APPDATA%\spotify-recap`:

| File | Purpose |
| :--- | :--- |
| `history.json` | Merged Extended Streaming History + auto-synced recent plays |
| `auth.json` | Encrypted Spotify OAuth tokens (`Electron safeStorage`) |
| `track-audio-cache.json` | Cached 30s waveform metrics (`BPM`, `RMS dBFS`, `Crest`, `ZCR`, `Gain dB`) |
| `artist-genres.json` | Cached artist genre tags |
| `theme.json` / `config.json` | Theme presets, custom CSS, Client ID & tray/startup preferences |

---

## Roadmap

- [ ] **English UI & i18n Localization** (switchable `VI / EN` interface)
- [ ] **Portable Installer Target** (NSIS / MSI alongside unpacked build)
- [ ] **Custom Keyboard Shortcuts** for Mix Studio & Playback controls

---

## Disclaimer

SpotStats is an independent, non-commercial personal analytics project and is not affiliated with, endorsed by, or sponsored by **Spotify AB**.
