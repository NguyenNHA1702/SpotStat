import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  BarChart3,
  CalendarRange,
  Clock,
  Database,
  Disc3,
  Download,
  ExternalLink,
  FileJson,
  Flame,
  Laptop,
  Maximize2,
  Music2,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { AuthTokens } from '../types/spotify';
import type {
  HistoryRecord,
  HistoryStats,
  ImportResult,
  ScreenTimeRange,
  ScreenTimeShareItem,
  ScreenTimeStats,
} from '../types/history';
import { fetchRecentlyPlayed } from '../lib/spotifyApi';
import { ListeningClock } from './ListeningClock';

type ShareModalItem = ScreenTimeShareItem & {
  deltaPercentFromPrevYear?: number | null;
  prevYearMsPlayed?: number;
};

interface DataSyncPanelProps {
  clientId: string;
  tokens: AuthTokens;
  artistGenresMap?: Record<string, string[]>;
  onTokensUpdated: (tokens: AuthTokens) => void;
  onStatsUpdated?: (stats: HistoryStats) => void;
}

const RANGE_OPTIONS: Array<{ id: ScreenTimeRange; label: string }> = [
  { id: '4w', label: '4 Tuần' },
  { id: '6m', label: '6 Tháng' },
  { id: '1y', label: '1 Năm' },
  { id: 'all', label: 'Full Time' },
];

function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} phút`;
  return `${hours.toLocaleString('vi-VN')} giờ ${mins} phút`;
}

function formatShortHours(ms: number): string {
  const hours = ms / 3_600_000;
  if (hours < 1) return `${Math.round(ms / 60_000)}p`;
  return `${hours.toFixed(hours >= 100 ? 0 : 1)}h`;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function ShareBreakdownList({
  title,
  icon,
  items,
  accentClass,
  emptyText,
  previewLimit = 6,
  onExpand,
}: {
  title: string;
  icon: React.ReactNode;
  items: ScreenTimeShareItem[];
  accentClass: string;
  emptyText: string;
  previewLimit?: number;
  onExpand?: () => void;
}) {
  const visible = items.slice(0, previewLimit);
  return (
    <div className="p-4 rounded-2xl glass-card space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5 min-w-0 truncate">
          {icon}
          <span className="truncate">{title}</span>
        </div>
        {onExpand && items.length > 0 && (
          <button
            type="button"
            onClick={onExpand}
            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-[10px] font-semibold text-zinc-200 cursor-pointer"
            title="Mở rộng xem toàn bộ danh sách"
          >
            <Maximize2 className="w-2.5 h-2.5 text-[var(--accent-primary)]" />
            <span>Mở rộng ({items.length})</span>
          </button>
        )}
      </div>
      {visible.length === 0 ? (
        <div className="text-xs text-zinc-500 py-3">{emptyText}</div>
      ) : (
        <div className="space-y-2">
          {visible.map((item, idx) => (
            <div key={`${item.name}-${idx}`} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 truncate">
                  <span className="font-medium text-zinc-100">{item.name}</span>
                  {item.subtitle && (
                    <span className="text-zinc-500 ml-1.5 text-[11px]">• {item.subtitle}</span>
                  )}
                </div>
                <div className="shrink-0 tabular-nums text-[11px] flex items-center gap-1.5">
                  <span className="text-zinc-400">
                    {Math.round(item.msPlayed / 60_000).toLocaleString('vi-VN')}p
                  </span>
                  <span className="font-bold text-white">{item.percent}%</span>
                </div>
              </div>
              <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, Math.max(3, item.percent))}%` }}
                  transition={{ duration: 0.45, delay: idx * 0.03, ease: [0.22, 1, 0.36, 1] }}
                  className={`h-full rounded-full ${accentClass}`}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function HourDetailPanel({
  bucket,
  totalSummary,
  compact,
  onClearHour,
  onExpandShare,
}: {
  bucket: ScreenTimeStats['hourly'][number] | null;
  totalSummary: {
    msPlayed: number;
    plays: number;
    topArtists: ScreenTimeShareItem[];
    topTracks: ScreenTimeShareItem[];
    topGenres: ScreenTimeShareItem[];
  };
  compact?: boolean;
  onClearHour?: () => void;
  onExpandShare: (title: string, items: ScreenTimeShareItem[], accentClass: string) => void;
}) {
  const isSingleHour = bucket !== null;
  const hourLabel = isSingleHour
    ? `${String(bucket.hour).padStart(2, '0')}:00 – ${String(bucket.hour).padStart(2, '0')}:59`
    : 'Tổng tất cả 24 giờ (00:00 – 23:59)';
  const artists = isSingleHour ? bucket.topArtists : totalSummary.topArtists;
  const tracks = isSingleHour ? bucket.topTracks : totalSummary.topTracks;
  const genres = isSingleHour ? bucket.topGenres : totalSummary.topGenres;
  const msPlayed = isSingleHour ? bucket.msPlayed : totalSummary.msPlayed;
  const plays = isSingleHour ? bucket.plays : totalSummary.plays;
  const pctLabel = isSingleHour ? `${bucket.percentOfTotal}% tổng thời gian` : '100% toàn bộ các giờ';

  return (
    <div className={compact ? 'space-y-3' : 'pt-3 border-t border-white/10 space-y-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] text-xs font-bold">
            {hourLabel}
          </span>
          <span>
            {formatDuration(msPlayed)} ({pctLabel})
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isSingleHour && onClearHour && (
            <button
              type="button"
              onClick={onClearHour}
              className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-zinc-200 cursor-pointer"
            >
              Xem tổng 24h
            </button>
          )}
          <span className="text-xs text-zinc-400">
            {plays.toLocaleString('vi-VN')} lượt phát
          </span>
        </div>
      </div>

      <div className={compact ? 'grid sm:grid-cols-2 gap-3' : 'grid md:grid-cols-3 gap-3'}>
        <ShareBreakdownList
          title={isSingleHour ? 'Nghệ sĩ trong giờ này (%)' : 'Nghệ sĩ (Tổng các giờ %)'}
          icon={<Users className="w-3.5 h-3.5 text-emerald-400" />}
          items={artists}
          previewLimit={5}
          accentClass="bg-emerald-400"
          emptyText="Chưa có dữ liệu."
          onExpand={() =>
            onExpandShare(`Nghệ sĩ (${hourLabel})`, artists, 'bg-emerald-400')
          }
        />
        <ShareBreakdownList
          title={isSingleHour ? 'Bài hát trong giờ này (%)' : 'Bài hát (Tổng các giờ %)'}
          icon={<Disc3 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />}
          items={tracks}
          previewLimit={5}
          accentClass="bg-[var(--accent-primary)]"
          emptyText="Chưa có dữ liệu."
          onExpand={() =>
            onExpandShare(`Bài hát (${hourLabel})`, tracks, 'bg-[var(--accent-primary)]')
          }
        />
        <div className={compact ? 'sm:col-span-2' : ''}>
          <ShareBreakdownList
            title={isSingleHour ? 'Thể loại trong giờ này (%)' : 'Thể loại (Tổng các giờ %)'}
            icon={<Tag className="w-3.5 h-3.5 text-violet-400" />}
            items={genres}
            previewLimit={5}
            accentClass="bg-violet-400"
            emptyText="Chưa có dữ liệu thể loại."
            onExpand={() =>
              onExpandShare(`Thể loại (${hourLabel})`, genres, 'bg-violet-400')
            }
          />
        </div>
      </div>
    </div>
  );
}

export function DataSyncPanel({
  clientId,
  tokens,
  artistGenresMap = {},
  onTokensUpdated,
  onStatsUpdated,
}: DataSyncPanelProps) {
  const [stats, setStats] = useState<HistoryStats | null>(null);
  const [screenTime, setScreenTime] = useState<ScreenTimeStats | null>(null);
  const [screenTimeError, setScreenTimeError] = useState<string | null>(null);
  const [range, setRange] = useState<ScreenTimeRange>('all');
  const [chartMode, setChartMode] = useState<'clock' | 'bars'>('clock');
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [recentRecords, setRecentRecords] = useState<HistoryRecord[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [bgSettings, setBgSettings] = useState({ minimizeToTray: true, openAtLogin: false });
  const [expandedShare, setExpandedShare] = useState<{
    title: string;
    items: ShareModalItem[];
    accentClass: string;
  } | null>(null);
  const [expandedRecent, setExpandedRecent] = useState(false);
  const [modalSearch, setModalSearch] = useState('');
  const [selectedYear, setSelectedYear] = useState<string | null>(null);

  function openShareModal(title: string, items: ShareModalItem[], accentClass: string) {
    setModalSearch('');
    setExpandedShare({ title, items, accentClass });
  }

  async function toggleBackgroundSetting(key: 'minimizeToTray' | 'openAtLogin') {
    const next = { ...bgSettings, [key]: !bgSettings[key] };
    setBgSettings(next);
    await window.spotifyBridge?.saveBackgroundSettings?.(next);
  }

  async function refreshScreenTime(targetRange: ScreenTimeRange) {
    if (!window.spotifyBridge?.getScreenTime) {
      setScreenTimeError(
        'Electron main/preload chưa nạp IPC Screen Time mới — hãy tắt app và chạy lại "npm run dev".'
      );
      return;
    }
    try {
      const st = await window.spotifyBridge.getScreenTime(targetRange, artistGenresMap);
      setScreenTimeError(null);
      setScreenTime(st);
      setSelectedHour((prev) => {
        if (prev === null) return null;
        return st.hourly[prev] ? prev : null;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setScreenTimeError(
        msg.includes('No handler')
          ? 'Main process đang chạy bản cũ (chưa có handler get-screen-time). Hãy Ctrl+C rồi chạy lại "npm run dev".'
          : msg
      );
    }
  }

  async function loadLocalHistory() {
    if (!window.spotifyBridge) return;
    const data = await window.spotifyBridge.loadHistory();
    setStats(data.stats);
    setRecentRecords(data.recentRecords);
    onStatsUpdated?.(data.stats);
    await refreshScreenTime(range);
  }

  async function handleSyncRecent(silent = false) {
    if (!window.spotifyBridge || syncing) return;
    setSyncing(true);
    try {
      const { records, tokens: updated } = await fetchRecentlyPlayed(clientId, tokens, 50);
      onTokensUpdated(updated);
      const result: ImportResult = await window.spotifyBridge.appendRecentHistory(records);
      setStats(result.stats);
      onStatsUpdated?.(result.stats);
      const reloaded = await window.spotifyBridge.loadHistory();
      setRecentRecords(reloaded.recentRecords);
      await refreshScreenTime(range);

      if (!silent || result.added > 0) {
        setBanner(
          `Đồng bộ gần đây hoàn tất: +${result.added} lượt nghe mới (${result.skipped} trùng đã bỏ qua).`
        );
      }
    } catch (err) {
      if (!silent) {
        setBanner(err instanceof Error ? err.message : 'Lỗi đồng bộ recently-played');
      }
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    void (async () => {
      const bg = await window.spotifyBridge?.getBackgroundSettings?.().catch(() => null);
      if (bg) setBgSettings(bg);
      await loadLocalHistory();
      await handleSyncRecent(true);
    })();
    // Run once on mount when authenticated
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const genreCount = Object.keys(artistGenresMap).length;
  useEffect(() => {
    void refreshScreenTime(range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, genreCount]);

  async function handleImportJson() {
    if (!window.spotifyBridge || importing) return;
    const filePaths = await window.spotifyBridge.pickHistoryFiles();
    if (filePaths.length === 0) return;

    setImporting(true);
    try {
      const result = await window.spotifyBridge.importHistoryFiles(filePaths);
      setStats(result.stats);
      onStatsUpdated?.(result.stats);
      const reloaded = await window.spotifyBridge.loadHistory();
      setRecentRecords(reloaded.recentRecords);
      await refreshScreenTime(range);
      setBanner(
        `Đã nhập ${result.totalFiles} file JSON: +${result.added} lượt mới, ${result.upgraded} lượt nâng cấp từ API, ${result.skipped} trùng.`
      );
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Lỗi đọc file JSON');
    } finally {
      setImporting(false);
    }
  }

  async function handleClearHistory() {
    if (!window.spotifyBridge) return;
    await window.spotifyBridge.clearHistory();
    setConfirmClear(false);
    setBanner('Đã xóa dữ liệu lịch sử cục bộ.');
    await loadLocalHistory();
  }

  const activeHourBucket =
    screenTime && selectedHour !== null ? screenTime.hourly[selectedHour] ?? null : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      {/* Action Bar */}
      <div className="p-5 rounded-2xl glass-card flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Database className="w-4 h-4 text-[var(--accent-primary)]" />
            Screen Time & Kho dữ liệu lịch sử
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Import file <code>Streaming_History_Audio_*.json</code> để mở khóa thống kê từng giờ, %
            thể loại/nghệ sĩ/bài hát và lịch sử thay đổi qua các năm.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleImportJson}
            disabled={importing}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] text-black font-semibold text-xs hover:brightness-110 disabled:opacity-60 transition cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            {importing ? 'Đang xử lý JSON...' : 'Import JSON Lịch Sử'}
          </button>

          <button
            onClick={() =>
              void window.spotifyBridge?.openExternal('https://www.spotify.com/account/privacy/')
            }
            className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-medium transition cursor-pointer"
            title="Mở trang Spotify Privacy (kéo xuống cuối -> tick Extended streaming history -> Request data)"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            Trang Export Spotify
          </button>

          <button
            onClick={() => void handleSyncRecent(false)}
            disabled={syncing}
            className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-zinc-800 border border-[var(--border-subtle)] text-xs font-medium transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Đang sync...' : 'Sync 50 bài gần nhất'}
          </button>

          {stats && stats.totalPlays > 0 && (
            confirmClear ? (
              <button
                onClick={handleClearHistory}
                className="px-3 py-2.5 rounded-xl bg-red-500/20 border border-red-500/40 text-red-300 text-xs font-medium cursor-pointer"
              >
                Xác nhận xóa DB?
              </button>
            ) : (
              <button
                onClick={() => setConfirmClear(true)}
                className="p-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-red-500/15 border border-[var(--border-subtle)] text-zinc-400 hover:text-red-300 transition cursor-pointer"
                title="Xóa dữ liệu lịch sử local"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>

      {/* Background Tray & Auto-Sync Settings */}
      <div className="p-4 rounded-2xl glass-card flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-zinc-200">
            Chạy nền & Auto-Sync (15 phút/lần — tự gom cả bài nghe trên điện thoại)
          </div>
          <div className="text-[11px] text-zinc-400">
            Khi bật chạy nền, bấm nút đóng (X) sẽ thu app xuống khay hệ thống (System Tray) để tiếp
            tục đồng bộ âm thầm.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void toggleBackgroundSetting('minimizeToTray')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
              bgSettings.minimizeToTray
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-white/5 border-white/10 text-zinc-400'
            }`}
          >
            {bgSettings.minimizeToTray ? '✓ Thu xuống Tray khi đóng' : 'Thoát hẳn khi đóng'}
          </button>
          <button
            type="button"
            onClick={() => void toggleBackgroundSetting('openAtLogin')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
              bgSettings.openAtLogin
                ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
                : 'bg-white/5 border-white/10 text-zinc-400'
            }`}
          >
            {bgSettings.openAtLogin ? '✓ Tự mở cùng Windows' : 'Mở cùng Windows: Tắt'}
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await window.spotifyBridge?.createDesktopShortcut?.();
              if (res?.ok) {
                setBanner(`Đã tạo Shortcut ngoài Desktop: ${res.shortcutPath}`);
              } else {
                setBanner('Không tạo được Shortcut Desktop (hãy kiểm tra quyền ghi Desktop).');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border bg-white/10 hover:bg-white/20 border-white/15 text-white cursor-pointer"
          >
            <Laptop className="w-3.5 h-3.5 text-cyan-300" />
            Tạo Shortcut Desktop
          </button>
        </div>
      </div>

      {banner && (
        <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
          {banner}
        </div>
      )}

      {screenTimeError && (
        <div className="px-4 py-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 text-xs">
          {screenTimeError}
        </div>
      )}

      {/* Screen Time Range Selector + Export by Range */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#18181b] border border-white/10">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setRange(opt.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                  range === opt.id
                    ? 'bg-[var(--accent-primary)] text-black shadow'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={async () => {
              const res = await window.spotifyBridge?.exportHistoryData?.(range);
              if (res && !res.canceled) {
                setBanner(
                  `Đã xuất ${res.count.toLocaleString('vi-VN')} lượt nghe (${
                    RANGE_OPTIONS.find((r) => r.id === range)?.label
                  }) ra: ${res.filePath}`
                );
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 text-xs font-semibold text-white cursor-pointer"
            title="Xuất dữ liệu lịch sử & thống kê theo đúng mốc thời gian đang chọn (JSON hoặc CSV)"
          >
            <Download className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            Export {RANGE_OPTIONS.find((r) => r.id === range)?.label} (JSON/CSV)
          </button>
        </div>

        {stats && (
          <div className="text-xs text-zinc-400 flex items-center gap-3">
            <span>
              Dữ liệu: {formatDate(stats.earliestTs)} → {formatDate(stats.latestTs)}
            </span>
            <span>•</span>
            <span>
              {stats.jsonCount.toLocaleString('vi-VN')} JSON + {stats.apiCount} API
            </span>
          </div>
        )}
      </div>

      {/* Screen Time KPI Cards */}
      {screenTime && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl glass-card chromatic-card-hover space-y-1">
            <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              Screen Time ({RANGE_OPTIONS.find((r) => r.id === range)?.label})
            </div>
            <div className="text-lg font-bold">{formatDuration(screenTime.totalMsPlayed)}</div>
            <div className="text-[11px] text-zinc-500">
              {screenTime.totalPlays.toLocaleString('vi-VN')} lượt phát
            </div>
          </div>

          <div className="p-4 rounded-2xl glass-card chromatic-card-hover space-y-1">
            <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              Trung bình mỗi ngày nghe
            </div>
            <div className="text-lg font-bold">
              {screenTime.avgMinutesPerActiveDay.toLocaleString('vi-VN')} phút / ngày
            </div>
            <div className="text-[11px] text-zinc-500">
              Hoạt động {screenTime.activeDays.toLocaleString('vi-VN')} ngày
            </div>
          </div>

          <div className="p-4 rounded-2xl glass-card chromatic-card-hover space-y-1">
            <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              Giờ nghe nhiều nhất
            </div>
            <div className="text-lg font-bold">
              {screenTime.peakHour !== null
                ? `${String(screenTime.peakHour).padStart(2, '0')}:00 – ${String(
                    screenTime.peakHour
                  ).padStart(2, '0')}:59`
                : '—'}
            </div>
            <div className="text-[11px] text-zinc-500">
              {screenTime.uniqueArtists.toLocaleString('vi-VN')} nghệ sĩ •{' '}
              {screenTime.uniqueTracks.toLocaleString('vi-VN')} bài hát
            </div>
          </div>

          <div className="p-4 rounded-2xl glass-card chromatic-card-hover space-y-1">
            <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
              <FileJson className="w-3.5 h-3.5 text-violet-400" />
              Streak & Skip Rate
            </div>
            <div className="text-lg font-bold">{stats?.longestStreakDays ?? 0} ngày liên tục</div>
            <div className="text-[11px] text-zinc-500">
              Hiện tại: {stats?.currentStreakDays ?? 0} ngày • Skip: {stats?.skipRate ?? 0}%
            </div>
          </div>
        </div>
      )}

      {/* Interactive Listening Clock (stats.fm) + Screen Time 24h Bars + Hourly Detail Inspector */}
      {screenTime && screenTime.totalPlays > 0 && (
        <div className="p-5 rounded-2xl glass-card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                Listening Clock & Phân bổ 24 giờ (0h – 23h)
              </h4>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Di chuột hoặc bấm vào múi giờ bất kỳ để xem % nghệ sĩ, bài hát và thể loại đã nghe
                trong giờ đó.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {stats?.topDay && (
                <span className="text-[11px] text-zinc-400 bg-white/5 px-2.5 py-1 rounded-full">
                  Ngày nhiều nhất: {stats.topDay.date} (
                  {Math.round(stats.topDay.msPlayed / 60_000).toLocaleString('vi-VN')}p)
                </span>
              )}
              <div className="inline-flex items-center p-0.5 rounded-full bg-black/40 border border-white/10">
                <button
                  type="button"
                  onClick={() => setChartMode('clock')}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                    chartMode === 'clock'
                      ? 'bg-[var(--accent-primary)] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Clock 24h (stats.fm)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('bars')}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer flex items-center gap-1 ${
                    chartMode === 'bars'
                      ? 'bg-[var(--accent-primary)] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <BarChart3 className="w-3 h-3" />
                  Cột Screen Time
                </button>
              </div>
            </div>
          </div>

          {chartMode === 'clock' ? (
            <div className="grid lg:grid-cols-[330px_minmax(0,1fr)] gap-5 items-center">
              <div className="p-3 rounded-2xl bg-black/25 border border-white/5 flex flex-col items-center">
                <ListeningClock
                  hourly={screenTime.hourly}
                  selectedHour={selectedHour}
                  onSelectHour={(h) => setSelectedHour((prev) => (prev === h ? null : h))}
                />
                <div className="text-[11px] text-zinc-500 mt-2">
                  Bấm để chọn giờ • bấm lại để xem tổng 24h
                </div>
              </div>
              <HourDetailPanel
                bucket={activeHourBucket}
                totalSummary={{
                  msPlayed: screenTime.totalMsPlayed,
                  plays: screenTime.totalPlays,
                  topArtists: screenTime.topArtists,
                  topTracks: screenTime.topTracks,
                  topGenres: screenTime.topGenres,
                }}
                compact
                onClearHour={() => setSelectedHour(null)}
                onExpandShare={openShareModal}
              />
            </div>
          ) : (
            <>
              <div className="h-36 flex items-end gap-1 pt-4">
                {(() => {
                  const maxMs = Math.max(1, ...screenTime.hourly.map((h) => h.msPlayed));
                  return screenTime.hourly.map((bucket) => {
                    const hPct =
                      bucket.msPlayed > 0
                        ? Math.max(6, Math.round((bucket.msPlayed / maxMs) * 100))
                        : 2;
                    const mins = Math.round(bucket.msPlayed / 60_000);
                    const isSelected = selectedHour === bucket.hour;
                    return (
                      <button
                        key={bucket.hour}
                        type="button"
                        onClick={() =>
                          setSelectedHour((prev) => (prev === bucket.hour ? null : bucket.hour))
                        }
                        className="h-full flex-1 flex flex-col items-center justify-end gap-1.5 group cursor-pointer focus:outline-none"
                        title={`${bucket.hour}:00 — ${mins} phút (${bucket.percentOfTotal}% • ${bucket.plays} lượt)`}
                      >
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className={`w-full rounded-t transition-all ${
                              isSelected
                                ? 'bg-[var(--accent-primary)] shadow-[0_0_12px_rgba(244,63,94,0.45)]'
                                : bucket.msPlayed > 0
                                  ? 'bg-[var(--accent-primary)]/55 group-hover:bg-[var(--accent-primary)]/85'
                                  : 'bg-white/5'
                            }`}
                            style={{ height: `${hPct}%` }}
                          />
                        </div>
                        <span
                          className={`h-4 leading-4 text-[10px] tabular-nums ${
                            isSelected ? 'text-[var(--accent-primary)] font-bold' : 'text-zinc-500'
                          }`}
                        >
                          {bucket.hour % 2 === 0 ? `${bucket.hour}h` : '\u00A0'}
                        </span>
                      </button>
                    );
                  });
                })()}
              </div>
              <HourDetailPanel
                bucket={activeHourBucket}
                totalSummary={{
                  msPlayed: screenTime.totalMsPlayed,
                  plays: screenTime.totalPlays,
                  topArtists: screenTime.topArtists,
                  topTracks: screenTime.topTracks,
                  topGenres: screenTime.topGenres,
                }}
                onClearHour={() => setSelectedHour(null)}
                onExpandShare={openShareModal}
              />
            </>
          )}
        </div>
      )}

      {/* Overall Range Breakdown: Genres / Artists / Tracks */}
      {screenTime && screenTime.totalPlays > 0 && (
        <div className="grid md:grid-cols-3 gap-4">
          <ShareBreakdownList
            title="Top Thể loại (% thời gian)"
            icon={<Tag className="w-3.5 h-3.5 text-violet-400" />}
            items={screenTime.topGenres}
            previewLimit={6}
            accentClass="bg-violet-400"
            emptyText="Chưa có thông tin thể loại."
            onExpand={() =>
              openShareModal(
                `Toàn bộ Thể loại (${RANGE_OPTIONS.find((r) => r.id === range)?.label})`,
                screenTime.topGenres,
                'bg-violet-400'
              )
            }
          />
          <ShareBreakdownList
            title="Top Nghệ sĩ (% thời gian)"
            icon={<Users className="w-3.5 h-3.5 text-emerald-400" />}
            items={screenTime.topArtists}
            previewLimit={6}
            accentClass="bg-emerald-400"
            emptyText="Chưa có dữ liệu nghệ sĩ."
            onExpand={() =>
              openShareModal(
                `Toàn bộ Nghệ sĩ (${RANGE_OPTIONS.find((r) => r.id === range)?.label})`,
                screenTime.topArtists,
                'bg-emerald-400'
              )
            }
          />
          <ShareBreakdownList
            title="Top Bài hát (% thời gian)"
            icon={<Music2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />}
            items={screenTime.topTracks}
            previewLimit={6}
            accentClass="bg-[var(--accent-primary)]"
            emptyText="Chưa có dữ liệu bài hát."
            onExpand={() =>
              openShareModal(
                `Toàn bộ Bài hát (${RANGE_OPTIONS.find((r) => r.id === range)?.label})`,
                screenTime.topTracks,
                'bg-[var(--accent-primary)]'
              )
            }
          />
        </div>
      )}

      {/* Full-Time Year-over-Year Evolution */}
      {screenTime && screenTime.yearlyHistory.length > 0 && (
        <div className="p-5 rounded-2xl glass-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                <CalendarRange className="w-3.5 h-3.5 text-cyan-400" />
                Lịch sử thay đổi qua các năm (Full Time — {screenTime.yearlyHistory.length} năm)
              </h4>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                So sánh tổng giờ nghe, nghệ sĩ/bài hát dẫn đầu và mức độ thay đổi qua từng năm.
              </p>
            </div>
          </div>

          {/* Yearly Bar Chart */}
          <div className="text-[11px] text-zinc-400">
            Nhấn vào từng năm (hoặc thẻ bên dưới) để xem tóm tắt chi tiết thể loại, giờ nghe, nghệ sĩ và bài hát so với năm trước:
          </div>
          <div className="h-36 flex items-end gap-3 pt-2">
            {(() => {
              const activeYearStr =
                selectedYear ??
                screenTime.yearlyHistory[screenTime.yearlyHistory.length - 1]?.year ??
                null;
              const maxY = Math.max(1, ...screenTime.yearlyHistory.map((y) => y.msPlayed));
              return screenTime.yearlyHistory.map((y) => {
                const hPct = Math.max(8, Math.round((y.msPlayed / maxY) * 100));
                const isSel = activeYearStr === y.year;
                return (
                  <button
                    key={y.year}
                    type="button"
                    onClick={() => setSelectedYear(y.year)}
                    className={`h-full flex-1 max-w-[110px] flex flex-col items-center justify-end gap-1.5 group rounded-xl px-1.5 py-1 transition cursor-pointer ${
                      isSel ? 'bg-white/[0.08] ring-1 ring-[var(--accent-primary)]/60' : 'hover:bg-white/[0.04]'
                    }`}
                    title={`${y.year}: ${formatDuration(y.msPlayed)} • ${y.plays.toLocaleString('vi-VN')} lượt`}
                  >
                    <span className="text-[10px] font-semibold text-zinc-300 tabular-nums">
                      {formatShortHours(y.msPlayed)}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-lg transition-all ${
                          isSel
                            ? 'bg-gradient-to-t from-emerald-400 to-[var(--accent-primary)]'
                            : 'bg-gradient-to-t from-cyan-500/70 to-[var(--accent-primary)] group-hover:brightness-125'
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        isSel ? 'text-[var(--accent-primary)]' : 'text-zinc-200'
                      }`}
                    >
                      {y.year}
                    </span>
                  </button>
                );
              });
            })()}
          </div>

          {/* Selected Year Detailed Summary & Comparison vs Previous Year */}
          {(() => {
            const activeYearStr =
              selectedYear ??
              screenTime.yearlyHistory[screenTime.yearlyHistory.length - 1]?.year ??
              null;
            const activeY = screenTime.yearlyHistory.find((y) => y.year === activeYearStr);
            if (!activeY) return null;
            const diffMs =
              activeY.prevYearMsPlayed != null ? activeY.msPlayed - activeY.prevYearMsPlayed : null;
            const diffHours = diffMs != null ? Math.round(diffMs / 3_600_000) : null;

            return (
              <div className="p-4 rounded-2xl bg-black/35 border border-[var(--accent-primary)]/35 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div>
                    <div className="text-sm font-black text-white flex items-center gap-2">
                      <span className="text-[var(--accent-primary)]">Chi tiết năm {activeY.year}</span>
                      {activeY.deltaPercentFromPrevYear !== null && (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            activeY.deltaPercentFromPrevYear >= 0
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {activeY.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                          {activeY.deltaPercentFromPrevYear}% giờ nghe
                          {diffHours !== null &&
                            ` (${diffHours >= 0 ? '+' : ''}${diffHours.toLocaleString('vi-VN')}h)`}
                        </span>
                      )}
                      {activeY.deltaPlaysPercentFromPrevYear != null && (
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            activeY.deltaPlaysPercentFromPrevYear >= 0
                              ? 'bg-cyan-500/15 text-cyan-300'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {activeY.deltaPlaysPercentFromPrevYear >= 0 ? '+' : ''}
                          {activeY.deltaPlaysPercentFromPrevYear}% lượt phát
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-300 mt-1">
                      {formatDuration(activeY.msPlayed)} • {activeY.plays.toLocaleString('vi-VN')} lượt •{' '}
                      {activeY.activeDays} ngày • {activeY.uniqueArtists.toLocaleString('vi-VN')} nghệ sĩ •{' '}
                      {activeY.uniqueTracks.toLocaleString('vi-VN')} bài hát
                    </div>
                  </div>
                </div>

                <div className="grid md:grid-cols-3 gap-4">
                  {/* Top Genres of selected year vs prev year */}
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-purple-300">
                        Thể loại năm {activeY.year}
                      </div>
                      {activeY.topGenresList && activeY.topGenresList.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openShareModal(
                              `Thể loại năm ${activeY.year}`,
                              activeY.topGenresList!,
                              'bg-purple-400'
                            )
                          }
                          className="text-[10px] font-semibold text-purple-300 hover:text-white px-2 py-0.5 rounded-full bg-white/5 hover:bg-white/10 cursor-pointer"
                        >
                          Mở rộng ({activeY.topGenresList.length})
                        </button>
                      )}
                    </div>
                    {activeY.topGenresList && activeY.topGenresList.length > 0 ? (
                      <div className="space-y-1.5">
                        {activeY.topGenresList.slice(0, 8).map((g, i) => (
                          <div key={g.name} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-zinc-200">
                              <span className="text-zinc-500 mr-1">{i + 1}.</span>
                              {g.name}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px]">
                              <span className="text-zinc-400">{formatShortHours(g.msPlayed)}</span>
                              <span className="font-bold text-white">{g.percent}%</span>
                              {g.deltaPercentFromPrevYear !== null ? (
                                <span
                                  className={`font-semibold ${
                                    g.deltaPercentFromPrevYear >= 0 ? 'text-emerald-300' : 'text-rose-300'
                                  }`}
                                >
                                  {g.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                                  {g.deltaPercentFromPrevYear}%
                                </span>
                              ) : activeY.prevYearMsPlayed != null ? (
                                <span className="text-cyan-300 font-semibold">Mới</span>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-500">Chưa có nhãn thể loại cho năm này.</div>
                    )}
                  </div>

                  {/* Top Artists of selected year vs prev year */}
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                        Nghệ sĩ năm {activeY.year}
                      </div>
                      {activeY.topArtistsList && activeY.topArtistsList.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openShareModal(
                              `Nghệ sĩ năm ${activeY.year}`,
                              activeY.topArtistsList!,
                              'bg-emerald-400'
                            )
                          }
                          className="text-[10px] font-semibold text-emerald-300 hover:text-white px-2 py-0.5 rounded-full bg-white/5 hover:bg-white/10 cursor-pointer"
                        >
                          Mở rộng ({activeY.topArtistsList.length})
                        </button>
                      )}
                    </div>
                    {activeY.topArtistsList && activeY.topArtistsList.length > 0 ? (
                      <div className="space-y-1.5">
                        {activeY.topArtistsList.slice(0, 8).map((a, i) => (
                          <div key={a.name} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-zinc-200">
                              <span className="text-zinc-500 mr-1">{i + 1}.</span>
                              {a.name}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px]">
                              <span className="text-zinc-400">{formatShortHours(a.msPlayed)}</span>
                              <span className="font-bold text-white">{a.percent}%</span>
                              {a.deltaPercentFromPrevYear !== null ? (
                                <span
                                  className={`font-semibold ${
                                    a.deltaPercentFromPrevYear >= 0 ? 'text-emerald-300' : 'text-rose-300'
                                  }`}
                                >
                                  {a.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                                  {a.deltaPercentFromPrevYear}%
                                </span>
                              ) : activeY.prevYearMsPlayed != null ? (
                                <span className="text-cyan-300 font-semibold">Mới</span>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-500">Chưa có dữ liệu nghệ sĩ.</div>
                    )}
                  </div>

                  {/* Top Tracks of selected year */}
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-pink-300">
                        Top Bài hát năm {activeY.year}
                      </div>
                      {activeY.topTracksList && activeY.topTracksList.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openShareModal(
                              `Bài hát năm ${activeY.year}`,
                              activeY.topTracksList!,
                              'bg-pink-400'
                            )
                          }
                          className="text-[10px] font-semibold text-pink-300 hover:text-white px-2 py-0.5 rounded-full bg-white/5 hover:bg-white/10 cursor-pointer"
                        >
                          Mở rộng ({activeY.topTracksList.length})
                        </button>
                      )}
                    </div>
                    {activeY.topTracksList && activeY.topTracksList.length > 0 ? (
                      <div className="space-y-1.5">
                        {activeY.topTracksList.slice(0, 8).map((t, i) => (
                          <div key={`${t.name}-${i}`} className="flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 truncate">
                              <span className="text-zinc-500 mr-1">{i + 1}.</span>
                              <span className="text-zinc-200">{t.name}</span>
                              {t.subtitle && (
                                <span className="text-zinc-500 ml-1 text-[10px]">• {t.subtitle}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px]">
                              <span className="text-zinc-400">{t.plays} lượt</span>
                              <span className="font-bold text-white">
                                {Math.round(t.msPlayed / 60_000)}p
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-500">Chưa có dữ liệu bài hát.</div>
                    )}
                  </div>
                </div>

                {/* 24h Hourly Clock for selected year with % change vs prev year */}
                {activeY.hourlyMs && activeY.hourlyMs.some((m) => m > 0) && (
                  <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold uppercase tracking-wider text-cyan-300">
                        Đồng hồ 24h năm {activeY.year} (% thay đổi theo khung giờ vs năm trước)
                      </span>
                      <span className="text-zinc-400">Rê chuột vào từng giờ để xem chi tiết</span>
                    </div>
                    <div className="h-24 flex items-end gap-1 pt-2">
                      {(() => {
                        const maxH = Math.max(1, ...activeY.hourlyMs!);
                        return activeY.hourlyMs!.map((ms, h) => {
                          const hPct = Math.max(ms > 0 ? 8 : 2, Math.round((ms / maxH) * 100));
                          const prevMs = activeY.prevYearHourlyMs?.[h] ?? 0;
                          const delta =
                            activeY.prevYearHourlyMs && prevMs > 0
                              ? Math.round(((ms - prevMs) / prevMs) * 100)
                              : null;
                          const mins = Math.round(ms / 60_000);
                          return (
                            <div
                              key={h}
                              className="h-full flex-1 flex flex-col items-center justify-end gap-1 group"
                              title={`${String(h).padStart(2, '0')}h: ${mins.toLocaleString('vi-VN')} phút${
                                delta !== null ? ` (${delta >= 0 ? '+' : ''}${delta}% vs năm trước)` : ''
                              }`}
                            >
                              <div className="w-full flex-1 flex items-end">
                                <div
                                  className="w-full rounded-t bg-gradient-to-t from-cyan-500/70 to-[var(--accent-primary)] group-hover:brightness-125 transition-all"
                                  style={{ height: `${hPct}%` }}
                                />
                              </div>
                              <span className="h-3.5 leading-none text-[9px] text-zinc-400 tabular-nums">
                                {h % 3 === 0 ? `${h}h` : '\u00A0'}
                              </span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Year Cards */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
            {screenTime.yearlyHistory
              .slice()
              .reverse()
              .map((y) => {
                const activeYearStr =
                  selectedYear ??
                  screenTime.yearlyHistory[screenTime.yearlyHistory.length - 1]?.year ??
                  null;
                const isSel = activeYearStr === y.year;
                return (
                <button
                  key={y.year}
                  type="button"
                  onClick={() => setSelectedYear(y.year)}
                  className={`p-3.5 rounded-xl text-left border space-y-2 transition cursor-pointer ${
                    isSel
                      ? 'bg-white/[0.08] border-[var(--accent-primary)]/55'
                      : 'bg-black/25 border-white/5 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold text-white">{y.year}</span>
                    {y.deltaPercentFromPrevYear !== null && (
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          y.deltaPercentFromPrevYear >= 0
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {y.deltaPercentFromPrevYear >= 0 ? (
                          <TrendingUp className="w-3 h-3" />
                        ) : (
                          <TrendingDown className="w-3 h-3" />
                        )}
                        {y.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                        {y.deltaPercentFromPrevYear}% vs năm trước
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-300 font-medium">
                    {formatDuration(y.msPlayed)} • {y.plays.toLocaleString('vi-VN')} lượt •{' '}
                    {y.activeDays} ngày
                  </div>
                  <div className="text-[11px] text-zinc-400 space-y-0.5 pt-1 border-t border-white/5">
                    {y.topArtist && (
                      <div className="truncate">
                        Top Nghệ sĩ: <strong className="text-zinc-200">{y.topArtist.name}</strong> (
                        {y.topArtist.percent}%)
                      </div>
                    )}
                    {y.topTrack && (
                      <div className="truncate">
                        Top Bài hát: <strong className="text-zinc-200">{y.topTrack.name}</strong> (
                        {y.topTrack.plays} lượt)
                      </div>
                    )}
                    {y.topGenre && (
                      <div className="truncate">
                        Top Thể loại: <strong className="text-zinc-200">{y.topGenre.name}</strong> (
                        {y.topGenre.percent}%)
                      </div>
                    )}
                  </div>
                </button>
                );
              })}
          </div>
        </div>
      )}

      {/* Monthly Listening Trend */}
      {screenTime && screenTime.monthlyMinutes.length > 0 && (
        <div className="p-5 rounded-2xl glass-card space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Biến đổi thời lượng nghe qua các tháng ({screenTime.monthlyMinutes.length} mốc)
            </h4>
            <span className="text-[11px] text-zinc-400">Đơn vị: giờ / tháng</span>
          </div>
          <div className="h-32 flex items-end gap-1.5 overflow-x-auto pt-4 pb-1">
            {(() => {
              const list = screenTime.monthlyMinutes.slice(-36);
              const maxM = Math.max(1, ...list.map((m) => m.minutes));
              return list.map((m) => {
                const hPct = Math.max(8, Math.round((m.minutes / maxM) * 100));
                const hours = (m.minutes / 60).toFixed(1);
                return (
                  <div
                    key={m.period}
                    className="h-full flex-1 min-w-[26px] flex flex-col items-center justify-end gap-1 group"
                    title={`${m.period}: ${m.minutes.toLocaleString('vi-VN')} phút (${hours} giờ • ${m.plays} lượt)`}
                  >
                    <span className="text-[9px] text-zinc-400 tabular-nums opacity-0 group-hover:opacity-100 transition">
                      {hours}h
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className="w-full rounded-t bg-gradient-to-t from-[var(--accent-secondary)]/75 to-[var(--accent-primary)] group-hover:brightness-125 transition-all"
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                    <span className="text-[9px] text-zinc-500 tabular-nums truncate w-full text-center">
                      {m.period.slice(2)}
                    </span>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* Recent Plays */}
      {stats && stats.totalPlays > 0 && (
        <div className="p-5 rounded-2xl glass-card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5">
              <Music2 className="w-3.5 h-3.5" />
              Nghe gần đây nhất ({recentRecords.length} lượt mới nhất)
            </h4>
            {recentRecords.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setModalSearch('');
                  setExpandedRecent(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-[11px] font-semibold text-zinc-200 cursor-pointer"
              >
                <Maximize2 className="w-3 h-3 text-[var(--accent-primary)]" />
                Mở rộng xem tất cả ({recentRecords.length})
              </button>
            )}
          </div>
          <div className="grid md:grid-cols-2 gap-2 max-h-[240px] overflow-y-auto pr-1">
            {recentRecords.slice(0, 12).map((rec) => (
              <div
                key={rec.id}
                className="flex items-center justify-between text-sm p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.05] hover:bg-white/[0.07] transition"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{rec.trackName}</div>
                  <div className="truncate text-xs text-[var(--text-secondary)]">
                    {rec.artistName}
                  </div>
                </div>
                <span className="text-[11px] text-zinc-500 shrink-0 ml-2">
                  {new Date(rec.tsMs).toLocaleTimeString('vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Expanded Full-List Modal rendered into document.body so fixed inset-0 covers full viewport */}
      {createPortal(
        <AnimatePresence>
          {(expandedShare || expandedRecent) && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 sm:p-8"
            onClick={() => {
              setExpandedShare(null);
              setExpandedRecent(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[85vh] rounded-3xl glass-panel flex flex-col overflow-hidden"
            >
              <div className="p-5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white chromatic-text">
                    {expandedShare
                      ? expandedShare.title
                      : `Lịch sử nghe gần đây (${recentRecords.length} lượt)`}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    {expandedShare
                      ? `Hiển thị đầy đủ ${expandedShare.items.length} mục theo thời gian nghe`
                      : 'Ghi nhận tự động từ Spotify API & file JSON đã import'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={modalSearch}
                      onChange={(e) => setModalSearch(e.target.value)}
                      placeholder="Lọc nhanh..."
                      className="bg-black/40 border border-white/10 rounded-full pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-[var(--accent-primary)] focus:outline-none w-44 sm:w-56"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedShare(null);
                      setExpandedRecent(false);
                    }}
                    className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
                {expandedShare &&
                  expandedShare.items
                    .filter((item) => {
                      const q = modalSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.name.toLowerCase().includes(q) ||
                        (item.subtitle ?? '').toLowerCase().includes(q)
                      );
                    })
                    .map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.05] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-7 text-[11px] font-bold text-zinc-400 tabular-nums shrink-0">
                              #{idx + 1}
                            </span>
                            <div className="min-w-0 truncate">
                              <span className="font-semibold text-white">{item.name}</span>
                              {item.subtitle && (
                                <span className="text-zinc-400 ml-2 text-[11px]">
                                  • {item.subtitle}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="shrink-0 tabular-nums text-xs flex items-center gap-2.5">
                            <span className="text-zinc-400">{item.plays} lượt</span>
                            <span className="text-zinc-300">
                              {Math.round(item.msPlayed / 60_000).toLocaleString('vi-VN')} phút
                            </span>
                            <span className="font-bold text-white w-12 text-right">
                              {item.percent}%
                            </span>
                            {item.deltaPercentFromPrevYear !== undefined &&
                              item.deltaPercentFromPrevYear !== null && (
                                <span
                                  className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full ${
                                    item.deltaPercentFromPrevYear >= 0
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-rose-500/15 text-rose-300'
                                  }`}
                                >
                                  {item.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                                  {item.deltaPercentFromPrevYear}%
                                </span>
                              )}
                            {item.deltaPercentFromPrevYear === null && item.prevYearMsPlayed === 0 && (
                              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300">
                                Mới
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${expandedShare.accentClass}`}
                            style={{ width: `${Math.min(100, Math.max(2, item.percent))}%` }}
                          />
                        </div>
                      </div>
                    ))}

                {expandedRecent &&
                  recentRecords
                    .filter((rec) => {
                      const q = modalSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        rec.trackName.toLowerCase().includes(q) ||
                        rec.artistName.toLowerCase().includes(q) ||
                        rec.albumName.toLowerCase().includes(q)
                      );
                    })
                    .map((rec, idx) => (
                      <div
                        key={`${rec.id}-${idx}`}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.04] border border-white/[0.05]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 text-[11px] font-bold text-zinc-500 tabular-nums shrink-0">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">
                              {rec.trackName}
                            </div>
                            <div className="text-xs text-zinc-400 truncate">
                              {rec.artistName}
                              {rec.albumName ? ` • ${rec.albumName}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right text-[11px] text-zinc-400 tabular-nums">
                          <div>
                            {new Date(rec.tsMs).toLocaleTimeString('vi-VN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {new Date(rec.tsMs).toLocaleDateString('vi-VN')} •{' '}
                            {Math.round(rec.msPlayed / 60_000)}p
                          </div>
                        </div>
                      </div>
                    ))}
              </div>
            </motion.div>
          </motion.div>
        )}
        </AnimatePresence>,
        document.body
      )}
    </motion.div>
  );
}
