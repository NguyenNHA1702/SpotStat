import { contextBridge, ipcRenderer } from 'electron';

const bridge = {
  startOAuth: (authUrl: string) => ipcRenderer.invoke('spotify:start-oauth', authUrl),
  getConfig: () => ipcRenderer.invoke('spotify:get-config'),
  saveConfig: (config: { clientId: string }) => ipcRenderer.invoke('spotify:save-config', config),
  getTokens: () => ipcRenderer.invoke('spotify:get-tokens'),
  saveTokens: (tokens: unknown) => ipcRenderer.invoke('spotify:save-tokens', tokens),
  clearTokens: () => ipcRenderer.invoke('spotify:clear-tokens'),
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  pickHistoryFiles: () => ipcRenderer.invoke('history:pick-files'),
  importHistoryFiles: (filePaths: string[]) => ipcRenderer.invoke('history:import-files', filePaths),
  loadHistory: () => ipcRenderer.invoke('history:load'),
  appendRecentHistory: (records: unknown[]) => ipcRenderer.invoke('history:append-recent', records),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  getRaceData: (artistGenresMap?: Record<string, string[]>) =>
    ipcRenderer.invoke('history:get-race-data', artistGenresMap ?? {}),
  getScreenTime: (range: '4w' | '6m' | '1y' | 'all', artistGenresMap?: Record<string, string[]>) =>
    ipcRenderer.invoke('history:get-screen-time', range, artistGenresMap ?? {}),
  getEntityYearly: (query: { type: 'track' | 'artist'; uri?: string; name: string; artist?: string }) =>
    ipcRenderer.invoke('history:get-entity-yearly', query),
  getPlaylistYearly: (trackUris: string[]) =>
    ipcRenderer.invoke('history:get-playlist-yearly', trackUris),
  exportHistoryData: (range: '4w' | '6m' | '1y' | 'all') =>
    ipcRenderer.invoke('history:export-data', range),
  createDesktopShortcut: () => ipcRenderer.invoke('app:create-desktop-shortcut'),
  getLyrics: (params: { trackName: string; artistName: string; albumName?: string; durationSec?: number }) =>
    ipcRenderer.invoke('lyrics:get', params),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  setMiniMode: (mini: boolean) => ipcRenderer.invoke('window:set-mini-mode', mini),
  getThemeConfig: () => ipcRenderer.invoke('theme:get'),
  saveThemeConfig: (theme: { presetId: string; customCss: string }) =>
    ipcRenderer.invoke('theme:save', theme),
  getBackgroundSettings: () => ipcRenderer.invoke('app:get-background-settings'),
  saveBackgroundSettings: (settings: { minimizeToTray: boolean; openAtLogin: boolean }) =>
    ipcRenderer.invoke('app:save-background-settings', settings),
  enrichArtistGenres: (artistNames: string[]) =>
    ipcRenderer.invoke('genres:enrich-artists', artistNames),
  inspectTrackGenres: (params: { trackName: string; artistName: string; artistNames?: string[] }) =>
    ipcRenderer.invoke('genres:inspect-track', params),
  getAudioCache: () => ipcRenderer.invoke('audio:get-cache'),
  saveAudioCache: (entries: unknown) => ipcRenderer.invoke('audio:save-cache', entries),
  fetchTrackAudioPreview: (params: { trackName: string; artistName: string }) =>
    ipcRenderer.invoke('audio:fetch-preview', params),
  onTraySyncNow: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('tray:sync-now', handler);
    return () => ipcRenderer.removeListener('tray:sync-now', handler);
  },
  initBuiltInPlayer: (accessToken: string, forceRestart?: boolean) =>
    ipcRenderer.invoke('sdk:init', accessToken, forceRestart),
  getSdkToken: () => ipcRenderer.invoke('sdk:get-token'),
  reportSdkStatus: (status: unknown) => {
    ipcRenderer.send('sdk:report-status', status);
  },
  onBuiltInPlayerStatus: (callback: (status: unknown) => void) => {
    const handler = (_event: unknown, status: unknown) => callback(status);
    ipcRenderer.on('sdk:status', handler);
    return () => ipcRenderer.removeListener('sdk:status', handler);
  },
};

contextBridge.exposeInMainWorld('spotifyBridge', bridge);
