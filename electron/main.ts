import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, safeStorage, shell, Tray } from 'electron';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import {
  computeEntityYearlyBreakdown,
  computeHistoryStats,
  computeRaceData,
  computeScreenTimeStats,
  computeTrackSetYearlyBreakdown,
  invalidateHistoryCache,
  loadStoredHistory,
  mergeHistoryRecords,
  parseSpotifyJsonEntries,
  saveStoredHistory,
  type HistoryRecord,
  type ScreenTimeRange,
} from './historyStore';

const OAUTH_HOST = '127.0.0.1';
const OAUTH_PORT = 43821;
const REDIRECT_URI = `http://${OAUTH_HOST}:${OAUTH_PORT}/callback`;

// Preserve existing local database & auth cache directory after renaming app to SpotStats
try {
  const legacyUserData = path.join(app.getPath('appData'), 'spotify-recap');
  app.setPath('userData', legacyUserData);
} catch {
  // Ignore if unsupported
}

let mainWindow: BrowserWindow | null = null;
let sdkWindow: BrowserWindow | null = null;
let sdkServer: http.Server | null = null;
let sdkServerPort: number | null = null;
let latestSdkToken: string | null = null;
let latestSdkStatus: {
  status: 'idle' | 'connecting' | 'ready' | 'needs_reauth' | 'error';
  deviceId: string | null;
  message?: string;
} = { status: 'idle', deviceId: null };
let tray: Tray | null = null;
let isQuitting = false;
let activeOAuthServer: http.Server | null = null;
let pendingOAuthResolve: ((res: { code?: string; state?: string; error?: string }) => void) | null = null;

interface BackgroundSettings {
  minimizeToTray: boolean;
  openAtLogin: boolean;
}

function getBackgroundSettings(): BackgroundSettings {
  return readJsonFile<BackgroundSettings>('background.json', {
    minimizeToTray: true,
    openAtLogin: false,
  });
}

function createTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  const cx = 7.5;
  const cy = 7.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const idx = (y * size + x) * 4;
      if (dist <= 7.2) {
        // Soft circular badge blending #ff4d8d -> #1db954
        const t = x / (size - 1);
        const r = Math.round(255 * (1 - t) + 29 * t);
        const g = Math.round(77 * (1 - t) + 185 * t);
        const b = Math.round(141 * (1 - t) + 84 * t);
        const edgeAlpha = dist > 6.2 ? Math.max(0, Math.min(255, Math.round((7.2 - dist) * 255))) : 255;
        // Inner white dot / ring motif
        const isInner = dist >= 2.2 && dist <= 3.6;
        buf[idx] = isInner ? 255 : r;
        buf[idx + 1] = isInner ? 255 : g;
        buf[idx + 2] = isInner ? 255 : b;
        buf[idx + 3] = edgeAlpha;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function ensureTray(): void {
  if (tray) return;
  tray = new Tray(createTrayIcon());
  tray.setToolTip('SpotStats — Đang chạy nền & Auto-Sync');
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Mở SpotStats',
      click: () => {
        if (!mainWindow) createWindow();
        if (mainWindow?.isMinimized()) mainWindow.restore();
        mainWindow?.show();
        mainWindow?.focus();
      },
    },
    {
      label: 'Đồng bộ lịch sử ngay',
      click: () => {
        mainWindow?.webContents.send('tray:sync-now');
      },
    },
    { type: 'separator' },
    {
      label: 'Thoát hẳn',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    if (!mainWindow) createWindow();
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.show();
    mainWindow?.focus();
  });
}

function getDataFilePath(filename: string): string {
  return path.join(app.getPath('userData'), filename);
}

function readJsonFile<T>(filename: string, fallback: T): T {
  const filePath = getDataFilePath(filename);
  if (!fs.existsSync(filePath)) return fallback;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filename: string, data: unknown): void {
  const filePath = getDataFilePath(filename);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function isPackagedRuntime(): boolean {
  // Keep executable named `electron.exe` for Castlabs Widevine VMP (.sig),
  // which makes Electron's built-in `app.isPackaged` return false.
  // `process.defaultApp` is true only when launched as `electron .` during dev.
  return app.isPackaged || !process.defaultApp;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 680,
    minHeight: 400,
    backgroundColor: '#000000',
    frame: false,
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const distHtmlPath = path.join(__dirname, '../dist/index.html');
  const isDev = !isPackagedRuntime();
  if (isDev) {
    mainWindow.webContents.once('did-fail-load', (_e, _code, _desc, validatedURL) => {
      if (validatedURL.startsWith('http://127.0.0.1:5173') && fs.existsSync(distHtmlPath)) {
        void mainWindow?.loadFile(distHtmlPath);
      }
    });
    void mainWindow.loadURL('http://127.0.0.1:5173');
  } else {
    void mainWindow.loadFile(distHtmlPath);
  }

  mainWindow.on('close', (event) => {
    const bg = getBackgroundSettings();
    if (!isQuitting && bg.minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function closeActiveOAuthServer(): void {
  if (pendingOAuthResolve) {
    pendingOAuthResolve({ error: 'Đã hủy hoặc bắt đầu phiên đăng nhập mới.' });
    pendingOAuthResolve = null;
  }
  if (activeOAuthServer) {
    activeOAuthServer.close();
    activeOAuthServer = null;
  }
}

function renderCallbackHtml(ok: boolean, message: string): string {
  const accent = ok ? '#1DB954' : '#ef4444';
  const title = ok ? 'Đã kết nối Spotify!' : 'Kết nối thất bại';
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#09090b; color:#fafafa; display:grid; place-items:center; min-height:100vh; }
    .card { background:#18181b; border:1px solid #27272a; border-radius:20px; padding:32px 36px; max-width:420px; text-align:center; box-shadow:0 20px 50px rgba(0,0,0,.5); }
    .dot { width:14px; height:14px; border-radius:999px; background:${accent}; margin:0 auto 16px; box-shadow:0 0 20px ${accent}; }
    h1 { margin:0 0 8px; font-size:20px; }
    p { margin:0; color:#a1a1aa; font-size:14px; line-height:1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="dot"></div>
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;
}

ipcMain.handle('spotify:start-oauth', async (_event, authUrl: string) => {
  closeActiveOAuthServer();

  return new Promise((resolve) => {
    pendingOAuthResolve = resolve;
    const server = http.createServer((req, res) => {
      if (!req.url) {
        res.writeHead(400);
        res.end();
        return;
      }

      const url = new URL(req.url, `http://${OAUTH_HOST}:${OAUTH_PORT}`);
      if (url.pathname !== '/callback') {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      const code = url.searchParams.get('code') ?? undefined;
      const state = url.searchParams.get('state') ?? undefined;
      const error = url.searchParams.get('error') ?? undefined;

      const ok = Boolean(code && !error);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackHtml(
          ok,
          ok
            ? 'Bạn có thể đóng tab trình duyệt này và quay lại ứng dụng SpotStats.'
            : `Lỗi từ Spotify: ${error ?? 'Không nhận được mã xác thực.'}`
        )
      );

      pendingOAuthResolve = null;
      closeActiveOAuthServer();
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
      resolve({ code, state, error });
    });

    server.on('error', (err) => {
      pendingOAuthResolve = null;
      closeActiveOAuthServer();
      resolve({ error: err.message });
    });

    activeOAuthServer = server;
    server.listen(OAUTH_PORT, OAUTH_HOST, () => {
      void shell.openExternal(authUrl);
    });
  });
});

ipcMain.handle('spotify:get-config', () => {
  return readJsonFile('config.json', { clientId: '' });
});

ipcMain.handle('spotify:save-config', (_event, config: { clientId: string }) => {
  writeJsonFile('config.json', { clientId: config.clientId.trim() });
});

ipcMain.handle('spotify:get-tokens', () => {
  const stored = readJsonFile<{ encrypted?: string; plain?: unknown } | null>('auth.json', null);
  if (!stored) return null;

  try {
    if (stored.encrypted && safeStorage.isEncryptionAvailable()) {
      const decrypted = safeStorage.decryptString(Buffer.from(stored.encrypted, 'base64'));
      return JSON.parse(decrypted);
    }
    if (stored.plain) return stored.plain;
  } catch {
    return null;
  }
  return null;
});

ipcMain.handle('spotify:save-tokens', (_event, tokens: unknown) => {
  const serialized = JSON.stringify(tokens);
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(serialized).toString('base64');
    writeJsonFile('auth.json', { encrypted });
  } else {
    writeJsonFile('auth.json', { plain: tokens });
  }
});

ipcMain.handle('spotify:clear-tokens', () => {
  const filePath = getDataFilePath('auth.json');
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
});

ipcMain.handle('app:open-external', async (_event, url: string) => {
  await shell.openExternal(url);
});

ipcMain.handle('app:get-info', () => ({
  version: app.getVersion(),
  userDataPath: app.getPath('userData'),
  redirectUri: REDIRECT_URI,
}));

ipcMain.handle('history:pick-files', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Chọn file Extended Streaming History JSON',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Spotify JSON', extensions: ['json'] }],
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle('history:import-files', (_event, filePaths: string[]) => {
  const userDataPath = app.getPath('userData');
  const stored = loadStoredHistory(userDataPath);
  const incoming: HistoryRecord[] = [];

  for (const filePath of filePaths) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        incoming.push(...parseSpotifyJsonEntries(parsed));
      }
    } catch {
      // Skip malformed JSON files
    }
  }

  const { merged, added, upgraded, skipped } = mergeHistoryRecords(stored.records, incoming);
  saveStoredHistory(userDataPath, {
    lastSyncAt: stored.lastSyncAt,
    records: merged,
  });

  return {
    added,
    upgraded,
    skipped,
    totalFiles: filePaths.length,
    stats: computeHistoryStats(merged, stored.lastSyncAt),
  };
});

ipcMain.handle('history:load', () => {
  const userDataPath = app.getPath('userData');
  const stored = loadStoredHistory(userDataPath);
  return {
    stats: computeHistoryStats(stored.records, stored.lastSyncAt),
    recentRecords: stored.records.slice(-200).reverse(),
  };
});

ipcMain.handle('history:append-recent', (_event, records: HistoryRecord[]) => {
  const userDataPath = app.getPath('userData');
  const stored = loadStoredHistory(userDataPath);
  const { merged, added, upgraded, skipped } = mergeHistoryRecords(stored.records, records);
  const lastSyncAt = new Date().toISOString();

  const finalRecords = added > 0 || upgraded > 0 ? merged : stored.records;
  if (added > 0 || upgraded > 0) {
    saveStoredHistory(userDataPath, {
      lastSyncAt,
      records: finalRecords,
    });
  } else {
    stored.lastSyncAt = lastSyncAt;
  }

  return {
    added,
    upgraded,
    skipped,
    totalFiles: 0,
    stats: computeHistoryStats(finalRecords, lastSyncAt),
  };
});

ipcMain.handle('history:clear', () => {
  const filePath = getDataFilePath('history.json');
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  invalidateHistoryCache();
});

ipcMain.handle('history:get-race-data', (_event, artistGenresMap?: Record<string, string[]>) => {
  const userDataPath = app.getPath('userData');
  const stored = loadStoredHistory(userDataPath);
  return computeRaceData(stored.records, artistGenresMap ?? {});
});

ipcMain.handle(
  'history:get-screen-time',
  (_event, range: ScreenTimeRange = 'all', artistGenresMap: Record<string, string[]> = {}) => {
    const userDataPath = app.getPath('userData');
    const stored = loadStoredHistory(userDataPath);
    return computeScreenTimeStats(stored.records, range, artistGenresMap);
  }
);

ipcMain.handle(
  'history:get-entity-yearly',
  (_event, query: { type: 'track' | 'artist'; uri?: string; name: string; artist?: string }) => {
    const userDataPath = app.getPath('userData');
    const stored = loadStoredHistory(userDataPath);
    return computeEntityYearlyBreakdown(stored.records, query);
  }
);

ipcMain.handle('history:get-playlist-yearly', (_event, trackUris: string[]) => {
  const userDataPath = app.getPath('userData');
  const stored = loadStoredHistory(userDataPath);
  return computeTrackSetYearlyBreakdown(stored.records, trackUris);
});

ipcMain.handle('history:export-data', async (_event, range: ScreenTimeRange = 'all') => {
  const userDataPath = app.getPath('userData');
  const stored = loadStoredHistory(userDataPath);
  const now = Date.now();
  const cutoff =
    range === '4w'
      ? now - 28 * 86_400_000
      : range === '6m'
        ? now - 180 * 86_400_000
        : range === '1y'
          ? now - 365 * 86_400_000
          : 0;
  const records = cutoff > 0 ? stored.records.filter((r) => r.tsMs >= cutoff) : stored.records;

  const label = range === 'all' ? 'lifetime' : range;
  const saveRes = await dialog.showSaveDialog({
    title: `Xuất dữ liệu nghe nhạc (${label})`,
    defaultPath: `spotify-recap-${label}-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [
      { name: 'JSON (Full Data + Stats)', extensions: ['json'] },
      { name: 'CSV (Excel / Google Sheets)', extensions: ['csv'] },
    ],
  });

  if (saveRes.canceled || !saveRes.filePath) {
    return { canceled: true, count: 0 };
  }

  const ext = path.extname(saveRes.filePath).toLowerCase();
  if (ext === '.csv') {
    const esc = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const header = 'ts,trackName,artistName,albumName,msPlayed,minutes,skipped,source,trackUri\n';
    const rows = records
      .map((r) =>
        [
          esc(r.ts),
          esc(r.trackName),
          esc(r.artistName),
          esc(r.albumName),
          r.msPlayed,
          (r.msPlayed / 60_000).toFixed(2),
          r.skipped ? 'true' : 'false',
          r.source,
          esc(r.trackUri),
        ].join(',')
      )
      .join('\n');
    fs.writeFileSync(saveRes.filePath, '\uFEFF' + header + rows, 'utf-8');
  } else {
    const payload = {
      exportedAt: new Date().toISOString(),
      range,
      totalRecords: records.length,
      summary: computeScreenTimeStats(records, 'all', {}),
      records,
    };
    fs.writeFileSync(saveRes.filePath, JSON.stringify(payload, null, 2), 'utf-8');
  }

  return { canceled: false, filePath: saveRes.filePath, count: records.length };
});

ipcMain.handle('app:create-desktop-shortcut', () => {
  const desktopDir = app.getPath('desktop');
  const shortcutPath = path.join(desktopDir, 'SpotStats.lnk');
  const appRoot = app.getAppPath();
  const isPackaged = isPackagedRuntime();

  const unpackedElectronExe = path.join(appRoot, 'release', 'win-unpacked', 'electron.exe');
  const unpackedSpotStatsExe = path.join(appRoot, 'release', 'win-unpacked', 'SpotStats.exe');
  const unpackedExe = fs.existsSync(unpackedElectronExe) ? unpackedElectronExe : unpackedSpotStatsExe;
  const targetExe = isPackaged
    ? process.execPath
    : fs.existsSync(unpackedExe)
      ? unpackedExe
      : process.execPath;
  const useArgs = targetExe === process.execPath && !isPackaged ? `"${appRoot}"` : '';

  const ok = shell.writeShortcutLink(shortcutPath, 'create', {
    target: targetExe,
    args: useArgs,
    cwd: path.dirname(targetExe),
    description: 'SpotStats — Personal Spotify Analytics & Mix Studio',
  });

  return { ok, shortcutPath, targetExe };
});

const lyricsCache = new Map<string, { syncedLyrics: string | null; plainLyrics: string | null }>();

ipcMain.handle(
  'lyrics:get',
  async (
    _event,
    params: { trackName: string; artistName: string; albumName?: string; durationSec?: number }
  ) => {
    const trackName = params.trackName?.trim() || '';
    const artistName = params.artistName?.trim() || '';
    if (!trackName || !artistName) return { syncedLyrics: null, plainLyrics: null };

    const key = `${trackName.toLowerCase()}::${artistName.toLowerCase()}`;
    const cached = lyricsCache.get(key);
    if (cached) return cached;

    try {
      const qs = new URLSearchParams({
        track_name: trackName,
        artist_name: artistName,
      });
      if (params.albumName) qs.set('album_name', params.albumName);
      if (params.durationSec) qs.set('duration', String(Math.round(params.durationSec)));

      let res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          syncedLyrics?: string | null;
          plainLyrics?: string | null;
        };
        const out = {
          syncedLyrics: data.syncedLyrics ?? null,
          plainLyrics: data.plainLyrics ?? null,
        };
        if (out.syncedLyrics || out.plainLyrics) {
          lyricsCache.set(key, out);
          return out;
        }
      }

      // Fallback to LRCLIB search if exact match wasn't found
      const searchQs = new URLSearchParams({
        track_name: trackName,
        artist_name: artistName,
      });
      res = await fetch(`https://lrclib.net/api/search?${searchQs.toString()}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const list = (await res.json()) as Array<{
          syncedLyrics?: string | null;
          plainLyrics?: string | null;
        }>;
        const first = list?.[0];
        if (first && (first.syncedLyrics || first.plainLyrics)) {
          const out = {
            syncedLyrics: first.syncedLyrics ?? null,
            plainLyrics: first.plainLyrics ?? null,
          };
          lyricsCache.set(key, out);
          return out;
        }
      }
    } catch {
      // Ignore network/timeout errors
    }

    const empty = { syncedLyrics: null, plainLyrics: null };
    lyricsCache.set(key, empty);
    return empty;
  }
);

ipcMain.handle('window:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('window:toggle-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});

ipcMain.handle('window:close', () => {
  mainWindow?.close();
});

ipcMain.handle('window:set-mini-mode', (_event, mini: boolean) => {
  if (!mainWindow) return;
  if (mini) {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    mainWindow.setMinimumSize(660, 380);
    mainWindow.setSize(760, 440, true);
    mainWindow.setAlwaysOnTop(true, 'floating');
  } else {
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setMinimumSize(880, 600);
    mainWindow.setSize(1240, 820, true);
    mainWindow.center();
  }
});

ipcMain.handle('theme:get', () => {
  return readJsonFile('theme.json', { presetId: 'recap-pink', customCss: '' });
});

ipcMain.handle('theme:save', (_event, theme: { presetId: string; customCss: string }) => {
  writeJsonFile('theme.json', theme);
});

ipcMain.handle('app:get-background-settings', () => {
  return getBackgroundSettings();
});

ipcMain.handle('app:save-background-settings', (_event, next: BackgroundSettings) => {
  const sanitized: BackgroundSettings = {
    minimizeToTray: Boolean(next.minimizeToTray),
    openAtLogin: Boolean(next.openAtLogin),
  };
  writeJsonFile('background.json', sanitized);
  try {
    app.setLoginItemSettings({ openAtLogin: sanitized.openAtLogin });
  } catch {
    // Ignore on platforms/modes where login items aren't supported
  }
  return sanitized;
});

const negativeGenreLookupCache = new Set<string>();

const ELECTRON_GENRE_ALIAS: Record<string, string> = {
  'hip-hop/rap': 'hip-hop/rap',
  'hip hop': 'hip-hop/rap',
  'hip-hop': 'hip-hop/rap',
  rap: 'hip-hop/rap',
  'r&b/soul': 'r&b/soul',
  'r&b': 'r&b/soul',
  rnb: 'r&b/soul',
  musique: 'pop',
  musica: 'pop',
  music: 'pop',
  alternativa: 'alternative',
  'singer/songwriter': 'acoustic',
  'singer-songwriter': 'acoustic',
  'jpop': 'j-pop',
  'japanese pop': 'j-pop',
  'kpop': 'k-pop',
  'korean pop': 'k-pop',
  'jrock': 'j-rock',
  'japanese rock': 'j-rock',
  anisong: 'anime',
  'anime song': 'anime',
  'electronica': 'electronic',
  dnb: 'drum and bass',
  'drum & bass': 'drum and bass',
  lofi: 'lo-fi',
  'pop latino': 'latin',
  dance: 'dance-pop',
  'video game': 'game ost',
};

function normalizeFetchedGenre(raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return ELECTRON_GENRE_ALIAS[clean] ?? clean;
}

const NON_MUSICAL_MB_TAG_RE =
  /\b(vtuber|virtual\s*(youtuber|singer|idol|artist|talent)|vsinger|utaite|hololive|nijisanji|seiyuu|voice actor|voice actress|youtuber|streamer|seen live|favorites|favourite)\b/i;

async function lookupMusicBrainzArtistInfo(
  artistName: string
): Promise<{ tags: string[]; country: string | null }> {
  try {
    const url = `https://musicbrainz.org/ws/2/artist/?query=artist:%22${encodeURIComponent(
      artistName
    )}%22&fmt=json&limit=1`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'SpotStats/1.0 (https://github.com/NguyenNHA1702/SpotStat)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return { tags: [], country: null };
    const json = (await res.json()) as {
      artists?: Array<{
        name?: string;
        country?: string;
        area?: { name?: string };
        tags?: Array<{ name?: string; count?: number }>;
      }>;
    };
    const hit = json.artists?.[0];
    if (!hit) return { tags: [], country: null };
    const country = hit.country?.toUpperCase() || hit.area?.name || null;
    const tags = (hit.tags ?? [])
      .filter((t) => t.name && (t.count ?? 0) >= 1)
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      .slice(0, 4)
      .map((t) => normalizeFetchedGenre(t.name!))
      .filter(
        (g) => g.length > 1 && g.length < 36 && !NON_MUSICAL_MB_TAG_RE.test(g)
      );
    if (country === 'VN' || country?.toLowerCase() === 'vietnam') {
      if (!tags.includes('v-pop')) tags.unshift('v-pop');
    } else if (country === 'JP' || country?.toLowerCase() === 'japan') {
      if (!tags.includes('j-pop') && !tags.includes('j-rock')) tags.push('j-pop');
    } else if (country === 'KR' || country?.toLowerCase() === 'south korea') {
      if (!tags.includes('k-pop')) tags.unshift('k-pop');
    }
    return { tags: Array.from(new Set(tags)), country };
  } catch {
    return { tags: [], country: null };
  }
}

async function lookupItunesArtistGenre(artistName: string): Promise<string[]> {
  let itunesTag: string | null = null;
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      artistName
    )}&entity=musicArtist&limit=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const json = (await res.json()) as {
        results?: Array<{ artistName?: string; primaryGenreName?: string }>;
      };
      const raw = json.results?.[0]?.primaryGenreName?.trim();
      if (raw) {
        const norm = normalizeFetchedGenre(raw);
        if (norm && norm !== 'music') itunesTag = norm;
      }
    }
  } catch {
    // Fall through to MusicBrainz enrichment
  }

  // Always check MusicBrainz when iTunes is missing or returns an overly broad catalog tag (e.g. "ambient", "pop", "electronic")
  const coarseSet = new Set(['pop', 'alternative', 'rock', 'ambient', 'electronic', 'edm', 'soundtrack']);
  const genres = new Set<string>();
  if (!itunesTag || coarseSet.has(itunesTag)) {
    const mb = await lookupMusicBrainzArtistInfo(artistName);
    for (const g of mb.tags) genres.add(g);
    // Keep iTunes label only if MusicBrainz found nothing OR itunesTag wasn't misleadingly 'ambient'
    if (itunesTag && (mb.tags.length === 0 || itunesTag !== 'ambient')) {
      genres.add(itunesTag);
    }
  } else if (itunesTag) {
    genres.add(itunesTag);
  }
  return Array.from(genres).slice(0, 4);
}

ipcMain.handle(
  'genres:inspect-track',
  async (_event, params: { trackName: string; artistName: string; artistNames?: string[] }) => {
    const trackName = (params?.trackName ?? '').trim();
    const cleanTrackTitle = trackName.replace(/\s*\(feat\.[^)]+\)/gi, '').trim();
    const artistNames = Array.from(
      new Set(
        [params?.artistName, ...(params?.artistNames ?? [])]
          .map((x) => (x ?? '').trim())
          .filter(Boolean)
      )
    ).slice(0, 3);
    const artistName = artistNames[0] ?? '';

    const out: Array<{ genre: string; reason: string; weight: number }> = [];
    const seen = new Set<string>();
    const push = (raw: string, reason: string, weight: number) => {
      const g = normalizeFetchedGenre(raw);
      if (!g || g === 'music' || NON_MUSICAL_MB_TAG_RE.test(g) || seen.has(g)) return;
      seen.add(g);
      out.push({ genre: g, reason, weight });
    };

    const [mbArtists, mbRecordingTags, vocadbTags, itunesSong, itunesVn] = await Promise.all([
      Promise.all(artistNames.map((a) => lookupMusicBrainzArtistInfo(a))),
      (async () => {
        if (!cleanTrackTitle || !artistName) return [] as string[];
        try {
          const url = `https://musicbrainz.org/ws/2/recording/?query=recording:%22${encodeURIComponent(
            cleanTrackTitle
          )}%22%20AND%20artist:%22${encodeURIComponent(artistName)}%22&fmt=json&limit=2`;
          const res = await fetch(url, {
            headers: {
              'User-Agent': 'SpotStats/1.0 (https://github.com/NguyenNHA1702/SpotStat)',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(4500),
          });
          if (!res.ok) return [] as string[];
          const json = (await res.json()) as {
            recordings?: Array<{ tags?: Array<{ name?: string; count?: number }> }>;
          };
          const tags: string[] = [];
          for (const rec of json.recordings ?? []) {
            for (const t of rec.tags ?? []) {
              if (t.name && (t.count ?? 0) >= 1) tags.push(t.name);
            }
          }
          return tags.slice(0, 5);
        } catch {
          return [] as string[];
        }
      })(),
      (async () => {
        if (!cleanTrackTitle) return [] as string[];
        try {
          const res = await fetch(
            `https://vocadb.net/api/songs?query=${encodeURIComponent(
              cleanTrackTitle
            )}&maxResults=6&nameMatchMode=Auto&lang=Romaji&fields=Tags`,
            {
              headers: {
                'User-Agent': 'SpotStats/1.0 (https://github.com/NguyenNHA1702/SpotStat)',
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(4000),
            }
          );
          if (!res.ok) return [] as string[];
          const json = (await res.json()) as {
            items?: Array<{
              artistString?: string;
              songType?: string;
              name?: string;
              tags?: Array<{ tag?: { name?: string }; count?: number }>;
            }>;
          };
          const lowerArtists = artistNames.map((a) => a.toLowerCase());
          const scored = (json.items ?? [])
            .map((it) => {
              const artStr = (it.artistString ?? '').toLowerCase();
              const artistHits = lowerArtists.filter((a) => artStr.includes(a)).length;
              const score = artistHits * 10 + (it.songType === 'Original' ? 2 : 0);
              return { it, artistHits, score };
            })
            .filter((x) => x.artistHits > 0)
            .sort((a, b) => b.score - a.score);

          const matched = scored[0]?.it;
          if (!matched) return [] as string[];

          const VOCADB_GENRE_ALLOW = new Map<string, string[]>([
            ['vocaloud', ['vocaloid', 'metal']],
            ['metal', ['metal']],
            ['metalcore', ['metalcore']],
            ['deathcore', ['death metal']],
            ['nu metal', ['nu metal']],
            ['rock', ['rock']],
            ['hard rock', ['hard rock']],
            ['pop rock', ['pop rock']],
            ['soft rock', ['rock']],
            ['j-rock', ['j-rock']],
            ['j-pop', ['j-pop']],
            ['pop', ['pop']],
            ['punk', ['punk']],
            ['emo', ['emo']],
            ['electronic', ['electronic']],
            ['electro', ['electronic']],
            ['edm', ['edm']],
            ['dubstep', ['dubstep']],
            ['drum and bass', ['drum and bass']],
            ['breakcore', ['breakcore']],
            ['trance', ['trance']],
            ['house', ['house']],
            ['techno', ['techno']],
            ['future bass', ['future bass']],
            ['hyperpop', ['hyperpop']],
            ['synthpop', ['synthpop']],
            ['ballad', ['ballad']],
            ['acoustic', ['acoustic']],
            ['contemporary folk', ['acoustic']],
            ['folk', ['acoustic']],
            ['jazz', ['jazz']],
            ['classical', ['classical']],
            ['hip-hop', ['hip-hop/rap']],
            ['rap', ['hip-hop/rap']],
            ['r&b', ['r&b/soul']],
            ['lo-fi', ['lo-fi']],
            ['denpa', ['denpa']],
            ['shoegaze', ['shoegaze']],
            ['city pop', ['city pop']],
            ['ambient', ['ambient']],
          ]);

          const list: string[] = ['vocaloid'];
          const seenVdb = new Set<string>(['vocaloid']);
          const sortedTags = [...(matched.tags ?? [])].sort(
            (a, b) => (b.count ?? 0) - (a.count ?? 0)
          );
          for (const tw of sortedTags) {
            const rawName = tw.tag?.name?.trim().toLowerCase();
            if (!rawName) continue;
            const mapped = VOCADB_GENRE_ALLOW.get(rawName);
            if (!mapped) continue;
            for (const g of mapped) {
              if (!seenVdb.has(g)) {
                seenVdb.add(g);
                list.push(g);
              }
            }
          }
          return list.slice(0, 6);
        } catch {
          return [] as string[];
        }
      })(),
      (async () => {
        try {
          const q = `${cleanTrackTitle} ${artistName}`.trim();
          const res = await fetch(
            `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=10`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (!res.ok) return [] as string[];
          const json = (await res.json()) as {
            results?: Array<{
              artistName?: string;
              trackName?: string;
              collectionName?: string;
              primaryGenreName?: string;
            }>;
          };
          const normTitle = cleanTrackTitle
            .toLowerCase()
            .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
            .replace(/[^a-z0-9\u00c0-\uffff\s]/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          const primaryLower = artistName.toLowerCase();
          const userArtistLowerSet = artistNames.map((a) => a.toLowerCase());
          const userIsRemix = /\b(remix|vip|club mix|bootleg|flip|sped up|nightcore)\b/i.test(
            trackName
          );

          const matched = (json.results ?? []).filter((r) => {
            if (!r.primaryGenreName || !r.artistName || !r.trackName) return false;
            const rArt = r.artistName.toLowerCase();
            const rTitle = r.trackName
              .toLowerCase()
              .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
              .replace(/[^a-z0-9\u00c0-\uffff\s]/gi, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            // Title must match target track (prevent "Let You Go" from matching "Umbrella")
            const titleOk =
              Boolean(normTitle) &&
              (rTitle === normTitle || rTitle.includes(normTitle) || normTitle.includes(rTitle));
            if (!titleOk) return false;
            // Artist must be led by one of our track's artists (reject DJ remixes "DJ X - Song (feat. Y)")
            const artistOk = userArtistLowerSet.some(
              (a) => rArt === a || rArt.startsWith(`${a} `) || rArt.startsWith(`${a},`) || rArt.startsWith(`${a} &`)
            );
            if (!artistOk) return false;
            // Skip remixes when original song isn't a remix
            if (
              !userIsRemix &&
              /\b(remix|club mix|vip mix|bootleg|remixed|nightcore|sped up)\b/i.test(
                `${r.trackName} ${r.collectionName ?? ''}`
              )
            ) {
              return false;
            }
            return true;
          });

          // Prefer exact primary-artist matches over collab hits
          const sorted = matched.sort((a, b) => {
            const aExact = (a.artistName ?? '').toLowerCase() === primaryLower ? 1 : 0;
            const bExact = (b.artistName ?? '').toLowerCase() === primaryLower ? 1 : 0;
            return bExact - aExact;
          });
          return sorted.slice(0, 2).map((r) => r.primaryGenreName!) as string[];
        } catch {
          return [] as string[];
        }
      })(),
      (async () => {
        try {
          const q = `${cleanTrackTitle} ${artistName}`.trim();
          const res = await fetch(
            `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=vn&entity=song&limit=5`,
            { signal: AbortSignal.timeout(4000) }
          );
          if (!res.ok) return null;
          const json = (await res.json()) as {
            results?: Array<{
              primaryGenreName?: string;
              artistName?: string;
              trackName?: string;
              collectionName?: string;
            }>;
          };
          const normTitle = cleanTrackTitle.toLowerCase().replace(/\([^)]*\)/g, '').trim();
          const primaryLower = artistName.toLowerCase();
          const userIsRemix = /\b(remix|vip|club mix|bootleg)\b/i.test(trackName);
          const hit = (json.results ?? []).find((r) => {
            if (!r.artistName || !r.trackName || !r.primaryGenreName) return false;
            const rArt = r.artistName.toLowerCase();
            const rTitle = r.trackName.toLowerCase().replace(/\([^)]*\)/g, '').trim();
            const artistOk =
              primaryLower && (rArt === primaryLower || rArt.startsWith(`${primaryLower} `));
            const titleOk =
              normTitle && (rTitle.includes(normTitle) || normTitle.includes(rTitle));
            const remixOk =
              userIsRemix ||
              !/\b(remix|club mix|bootleg|remixed)\b/i.test(
                `${r.trackName} ${r.collectionName ?? ''}`
              );
            return Boolean(artistOk && titleOk && remixOk);
          });
          return hit ?? null;
        } catch {
          return null;
        }
      })(),
    ]);

    let primaryCountry: string | null = null;
    for (const mb of mbArtists) {
      if (!primaryCountry && mb.country) primaryCountry = mb.country;
      for (const t of mb.tags) {
        push(
          t,
          mb.country ? `MusicBrainz (${mb.country})` : 'MusicBrainz tags',
          mb.country === 'VN' && t === 'v-pop' ? 96 : 90
        );
      }
    }
    for (const t of mbRecordingTags) {
      push(t, 'MusicBrainz Recording', 92);
    }
    for (const t of vocadbTags) {
      push(t, 'VocaDB', t.toLowerCase() === 'vocaloid' ? 98 : 88);
    }
    for (const g of itunesSong) {
      push(g, 'iTunes Song metadata', 86);
    }
    if (itunesVn?.primaryGenreName) {
      push(itunesVn.primaryGenreName, 'iTunes VN Store', 84);
    }

    return { signals: out, country: primaryCountry };
  }
);

ipcMain.handle('genres:enrich-artists', async (_event, artistNames: string[] = []) => {
  const cache = readJsonFile<Record<string, string[]>>('artist-genres.json', {});
  const pending: string[] = [];
  const seen = new Set<string>();

  for (const rawName of artistNames) {
    const trimmed = rawName?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key) || (cache[key]?.length ?? 0) > 0 || negativeGenreLookupCache.has(key)) {
      continue;
    }
    seen.add(key);
    pending.push(trimmed);
    if (pending.length >= 45) break;
  }

  let updated = false;
  const concurrency = 4;
  for (let i = 0; i < pending.length; i += concurrency) {
    const batch = pending.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (name) => {
        const key = name.toLowerCase();
        const genres = await lookupItunesArtistGenre(name);
        if (genres.length > 0) {
          cache[key] = genres;
          updated = true;
        } else {
          negativeGenreLookupCache.add(key);
        }
      })
    );
  }

  if (updated) {
    writeJsonFile('artist-genres.json', cache);
  }
  return cache;
});

ipcMain.handle('audio:get-cache', () => {
  return readJsonFile<Record<string, unknown>>('track-audio-cache.json', {});
});

ipcMain.handle('audio:save-cache', (_event, entries: Record<string, unknown>) => {
  if (!entries || typeof entries !== 'object') return;
  const existing = readJsonFile<Record<string, unknown>>('track-audio-cache.json', {});
  const merged = { ...existing, ...entries };
  writeJsonFile('track-audio-cache.json', merged);
});

function normalizePreviewMatchText(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scorePreviewCandidate(
  queryTrack: string,
  queryArtist: string,
  candTitle: string,
  candArtist: string
): number {
  const qt = normalizePreviewMatchText(queryTrack);
  const qa = normalizePreviewMatchText(queryArtist);
  const ct = normalizePreviewMatchText(candTitle);
  const ca = normalizePreviewMatchText(candArtist);
  let score = 0;

  if (qt && ct === qt) score += 5;
  else if (qt && (ct.includes(qt) || qt.includes(ct))) score += 3;
  else if (qt) {
    const qWords = qt.split(' ').filter((w) => w.length >= 2);
    const hits = qWords.filter((w) => ct.includes(w)).length;
    if (qWords.length > 0) score += (hits / qWords.length) * 2.5;
  }

  if (qa && ca) {
    if (ca === qa || ca.includes(qa) || qa.includes(ca)) score += 4;
    else {
      const aWords = qa.split(' ').filter((w) => w.length >= 2);
      const hits = aWords.filter((w) => ca.includes(w)).length;
      if (aWords.length > 0) score += (hits / aWords.length) * 2.5;
    }
  }

  // Penalize unrequested remixes, sped up, slowed, nightcore, live, or covers
  const rawQ = `${queryTrack} ${queryArtist}`.toLowerCase();
  const rawC = `${candTitle} ${candArtist}`.toLowerCase();
  const variantFlags = ['remix', 'sped up', 'slowed', 'nightcore', 'cover', 'instrumental', 'karaoke', 'live'];
  for (const flag of variantFlags) {
    if (rawC.includes(flag) && !rawQ.includes(flag)) {
      score -= 3.5;
    }
  }
  return score;
}

ipcMain.handle(
  'audio:fetch-preview',
  async (_event, params: { trackName: string; artistName: string }) => {
    const cleanTrack = (params?.trackName ?? '').trim();
    const cleanArtist = (params?.artistName ?? '').trim();
    const q = `${cleanTrack} ${cleanArtist}`.trim();
    if (!q) return { gainDb: null, deezerBpm: null, audioBase64: null, source: null };

    let gainDb: number | null = null;
    let deezerBpm: number | null = null;
    let previewUrl: string | null = null;
    let source: 'deezer' | 'itunes' | null = null;

    try {
      const dzSearchRes = await fetch(
        `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=6`
      );
      if (dzSearchRes.ok) {
        const dzJson = (await dzSearchRes.json()) as {
          data?: Array<{
            id: number;
            title?: string;
            preview?: string;
            artist?: { name?: string };
          }>;
        };
        const candidates = (dzJson.data ?? []).filter((d) => d?.id);
        if (candidates.length > 0) {
          let best = candidates[0];
          let bestScore = -999;
          for (const c of candidates) {
            const s =
              scorePreviewCandidate(cleanTrack, cleanArtist, c.title ?? '', c.artist?.name ?? '') +
              (c.preview ? 0.5 : 0);
            if (s > bestScore) {
              bestScore = s;
              best = c;
            }
          }
          if (best?.id && bestScore >= 1.5) {
            const dzTrackRes = await fetch(`https://api.deezer.com/track/${best.id}`);
            if (dzTrackRes.ok) {
              const tr = (await dzTrackRes.json()) as {
                gain?: number;
                bpm?: number;
                preview?: string;
              };
              if (typeof tr.gain === 'number' && Number.isFinite(tr.gain)) {
                gainDb = tr.gain;
              }
              if (typeof tr.bpm === 'number' && Number.isFinite(tr.bpm) && tr.bpm >= 45 && tr.bpm <= 230) {
                deezerBpm = Math.round(tr.bpm);
              }
              if (tr.preview) {
                previewUrl = tr.preview;
                source = 'deezer';
              }
            } else if (best.preview) {
              previewUrl = best.preview;
              source = 'deezer';
            }
          }
        }
      }
    } catch {
      // Fall back to iTunes
    }

    if (!previewUrl) {
      try {
        const itRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=6`
        );
        if (itRes.ok) {
          const itJson = (await itRes.json()) as {
            results?: Array<{ trackName?: string; artistName?: string; previewUrl?: string }>;
          };
          const candidates = (itJson.results ?? []).filter((r) => r.previewUrl);
          let bestUrl: string | null = null;
          let bestScore = -999;
          for (const c of candidates) {
            const s = scorePreviewCandidate(
              cleanTrack,
              cleanArtist,
              c.trackName ?? '',
              c.artistName ?? ''
            );
            if (s > bestScore) {
              bestScore = s;
              bestUrl = c.previewUrl ?? null;
            }
          }
          if (bestUrl && bestScore >= 1.5) {
            previewUrl = bestUrl;
            source = 'itunes';
          }
        }
      } catch {
        // Ignore
      }
    }

    if (!previewUrl) {
      return { gainDb, deezerBpm, audioBase64: null, source: null };
    }

    try {
      const audioRes = await fetch(previewUrl);
      if (!audioRes.ok) return { gainDb, deezerBpm, audioBase64: null, source: null };
      const buf = Buffer.from(await audioRes.arrayBuffer());
      return {
        gainDb,
        deezerBpm,
        audioBase64: buf.toString('base64'),
        source,
      };
    } catch {
      return { gainDb, deezerBpm, audioBase64: null, source: null };
    }
  }
);

function renderSdkPlayerHtml(): string {
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>SpotStats Audio Engine</title>
</head>
<body>
  <script>
    (function () {
      var bridge = window.spotifyBridge;
      var player = null;
      var lastDeviceId = null;

      function report(status, deviceId, message) {
        if (deviceId) lastDeviceId = deviceId;
        if (bridge && bridge.reportSdkStatus) {
          bridge.reportSdkStatus({
            status: status,
            deviceId: deviceId !== undefined ? deviceId : lastDeviceId,
            message: message
          });
        }
      }

      window.onSpotifyWebPlaybackSDKReady = function () {
        try {
          player = new window.Spotify.Player({
            name: 'SpotStats',
            volume: 0.75,
            getOAuthToken: function (cb) {
              if (bridge && bridge.getSdkToken) {
                bridge.getSdkToken().then(function (tok) {
                  cb(tok || '');
                }).catch(function () {
                  cb('');
                });
              } else {
                cb('');
              }
            }
          });

          player.addListener('ready', function (data) {
            var devId = data && data.device_id ? data.device_id : null;
            report('ready', devId);
          });
          player.addListener('not_ready', function () {
            lastDeviceId = null;
            report('connecting', null, 'Loa nội bộ tạm mất kết nối, đang kết nối lại...');
          });
          player.addListener('initialization_error', function (err) {
            lastDeviceId = null;
            report('error', null, (err && err.message) || 'Thiếu Widevine DRM để phát trực tiếp.');
          });
          player.addListener('authentication_error', function (err) {
            lastDeviceId = null;
            report('needs_reauth', null, (err && err.message) || 'Cần đăng nhập lại Spotify để cấp quyền streaming.');
          });
          player.addListener('account_error', function (err) {
            lastDeviceId = null;
            report('error', null, (err && err.message) || 'Spotify Web Playback yêu cầu tài khoản Spotify Premium.');
          });
          player.addListener('playback_error', function (err) {
            report('error', lastDeviceId, (err && err.message) || 'Lỗi phát nhạc Spotify (DRM / VMP).');
          });

          player.connect().then(function (ok) {
            if (!ok) {
              report('error', null, 'Không thể kết nối Spotify Web Playback SDK.');
            }
          }).catch(function (err) {
            report('error', null, String(err));
          });
        } catch (err) {
          report('error', null, String(err));
        }
      };

      var script = document.createElement('script');
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      script.onerror = function () {
        report('error', null, 'Không tải được Spotify Web Playback SDK.');
      };
      document.head.appendChild(script);
    })();
  </script>
</body>
</html>`;
}

async function ensureSdkServer(): Promise<number> {
  if (sdkServer && sdkServerPort) return sdkServerPort;
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (!req.url || !req.url.startsWith('/sdk-player')) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderSdkPlayerHtml());
    });

    server.on('error', () => {
      // Fallback to random ephemeral port if 43822 is busy
      const fallback = http.createServer((req, res) => {
        if (!req.url || !req.url.startsWith('/sdk-player')) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderSdkPlayerHtml());
      });
      fallback.listen(0, OAUTH_HOST, () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : 43822;
        sdkServer = fallback;
        sdkServerPort = port;
        resolve(port);
      });
      fallback.on('error', reject);
    });

    server.listen(43822, OAUTH_HOST, () => {
      sdkServer = server;
      sdkServerPort = 43822;
      resolve(43822);
    });
  });
}

async function ensureSdkWindow(): Promise<void> {
  if (sdkWindow && !sdkWindow.isDestroyed()) return;
  const port = await ensureSdkServer();
  sdkWindow = new BrowserWindow({
    show: false,
    width: 320,
    height: 240,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  sdkWindow.on('closed', () => {
    sdkWindow = null;
  });
  await sdkWindow.loadURL(`http://${OAUTH_HOST}:${port}/sdk-player`);
}

ipcMain.handle('sdk:init', async (_event, accessToken: string, forceRestart?: boolean) => {
  latestSdkToken = accessToken || null;
  if (!latestSdkToken) {
    return latestSdkStatus;
  }
  const shouldRestart =
    Boolean(forceRestart) ||
    latestSdkStatus.status === 'error' ||
    latestSdkStatus.status === 'needs_reauth';
  if (shouldRestart && sdkWindow && !sdkWindow.isDestroyed()) {
    sdkWindow.destroy();
    sdkWindow = null;
  }
  if (latestSdkStatus.status === 'idle' || shouldRestart) {
    latestSdkStatus = { status: 'connecting', deviceId: null };
    mainWindow?.webContents.send('sdk:status', latestSdkStatus);
  }
  try {
    await ensureSdkWindow();
  } catch (err) {
    latestSdkStatus = {
      status: 'error',
      deviceId: null,
      message: err instanceof Error ? err.message : 'Lỗi khởi tạo trình phát nội bộ.',
    };
    mainWindow?.webContents.send('sdk:status', latestSdkStatus);
  }
  return latestSdkStatus;
});

ipcMain.handle('sdk:get-token', () => latestSdkToken);

ipcMain.on('sdk:report-status', (_event, status) => {
  if (status && typeof status === 'object') {
    latestSdkStatus = status;
    mainWindow?.webContents.send('sdk:status', latestSdkStatus);
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (sdkWindow && !sdkWindow.isDestroyed()) {
    sdkWindow.destroy();
    sdkWindow = null;
  }
  if (sdkServer) {
    sdkServer.close();
    sdkServer = null;
    sdkServerPort = null;
  }
});

app.whenReady().then(async () => {
  try {
    const ecs = require('electron') as {
      components?: { whenReady?: () => Promise<void> };
    };
    if (ecs.components?.whenReady) {
      await ecs.components.whenReady();
    }
  } catch {
    // Non-ECS Electron or Widevine init issue; app continues normally
  }

  ensureTray();
  const bg = getBackgroundSettings();
  try {
    app.setLoginItemSettings({ openAtLogin: bg.openAtLogin });
  } catch {
    // Ignore
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  closeActiveOAuthServer();
  if (sdkWindow && !sdkWindow.isDestroyed()) {
    sdkWindow.destroy();
    sdkWindow = null;
  }
  if (sdkServer) {
    sdkServer.close();
    sdkServer = null;
    sdkServerPort = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
