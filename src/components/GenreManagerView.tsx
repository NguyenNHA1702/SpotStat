import { useMemo, useState } from 'react';
import {
  Check,
  GitBranch,
  Layers,
  Merge,
  Search,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import type { HistoryStats } from '../types/history';
import type { SpotifyArtistItem } from '../types/recap';
import { formatMinutes } from '../lib/statFormat';

interface GenreManagerViewProps {
  artistGenresMap: Record<string, string[]>;
  topArtists: SpotifyArtistItem[];
  historyStats: HistoryStats | null;
  onBatchUpdateGenres: (updates: Record<string, string[]>, noticeMsg: string) => void;
}

export function GenreManagerView({
  artistGenresMap,
  topArtists,
  historyStats,
  onBatchUpdateGenres,
}: GenreManagerViewProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'artists' | 'minutes' | 'name'>('artists');
  const [selectedGenres, setSelectedGenres] = useState<Set<string>>(new Set());

  // Mode panels: merge | branch | fuse
  const [opMode, setOpMode] = useState<'merge' | 'branch' | 'fuse'>('merge');

  // Merge state
  const [mergeTargetName, setMergeTargetName] = useState('');

  // Branch state
  const [branchSourceGenre, setBranchSourceGenre] = useState('');
  const [branchNewName, setBranchNewName] = useState('');
  const [branchSelectedArtists, setBranchSelectedArtists] = useState<Set<string>>(new Set());
  const [branchKeepOriginal, setBranchKeepOriginal] = useState(false);

  // Fuse state
  const [fuseNewName, setFuseNewName] = useState('');
  const [fuseLogic, setFuseLogic] = useState<'and' | 'or'>('and');
  const [fuseReplaceSources, setFuseReplaceSources] = useState(false);

  // Build normalized artist -> genres map (deduplicating Spotify IDs vs names cleanly)
  const artistStatsByName = useMemo(() => {
    const map = new Map<string, { msPlayed: number; plays: number }>();
    for (const a of historyStats?.topArtists ?? []) {
      map.set(a.name.toLowerCase(), { msPlayed: a.msPlayed, plays: a.plays });
    }
    return map;
  }, [historyStats]);

  // All distinct artist keys with readable display name
  const artistEntries = useMemo(() => {
    const map = new Map<string, { key: string; name: string; genres: string[]; msPlayed: number }>();
    const topById = new Map<string, SpotifyArtistItem>();
    for (const a of topArtists) {
      if (a.id) topById.set(a.id.toLowerCase(), a);
      const k = a.name.toLowerCase();
      const gs = artistGenresMap[k] ?? (a.id ? artistGenresMap[a.id.toLowerCase()] : undefined) ?? a.genres ?? [];
      map.set(k, {
        key: k,
        name: a.name,
        genres: Array.from(new Set(gs.map((g) => g.trim().toLowerCase()).filter(Boolean))),
        msPlayed: artistStatsByName.get(k)?.msPlayed ?? 0,
      });
    }
    for (const [rawKey, gs] of Object.entries(artistGenresMap)) {
      const k = rawKey.toLowerCase();
      if (topById.has(k)) continue; // avoid duplicating ID keys when name key already exists
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          name: rawKey,
          genres: Array.from(new Set((gs ?? []).map((g) => g.trim().toLowerCase()).filter(Boolean))),
          msPlayed: artistStatsByName.get(k)?.msPlayed ?? 0,
        });
      }
    }
    return Array.from(map.values());
  }, [artistGenresMap, topArtists, artistStatsByName]);

  // Aggregate Genre Stats
  const genreSummaries = useMemo(() => {
    const acc = new Map<
      string,
      { genre: string; artists: Array<{ key: string; name: string; msPlayed: number }>; totalMs: number }
    >();
    for (const art of artistEntries) {
      for (const g of art.genres) {
        const cur = acc.get(g) ?? { genre: g, artists: [], totalMs: 0 };
        cur.artists.push({ key: art.key, name: art.name, msPlayed: art.msPlayed });
        cur.totalMs += art.msPlayed;
        acc.set(g, cur);
      }
    }
    const q = search.trim().toLowerCase();
    return Array.from(acc.values())
      .map((entry) => ({
        ...entry,
        artists: entry.artists.sort((a, b) => b.msPlayed - a.msPlayed),
      }))
      .filter((g) => !q || g.genre.includes(q) || g.artists.some((a) => a.name.toLowerCase().includes(q)))
      .sort((a, b) => {
        if (sortBy === 'minutes') return b.totalMs - a.totalMs || b.artists.length - a.artists.length;
        if (sortBy === 'name') return a.genre.localeCompare(b.genre);
        return b.artists.length - a.artists.length || b.totalMs - a.totalMs;
      });
  }, [artistEntries, search, sortBy]);

  function toggleSelectGenre(g: string) {
    setSelectedGenres((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });
  }

  function handleMerge() {
    const target = mergeTargetName.trim().toLowerCase();
    if (selectedGenres.size < 2 || !target) return;
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      if (clean.some((g) => selectedGenres.has(g))) {
        const nextList = clean.map((g) => (selectedGenres.has(g) ? target : g));
        updates[key] = Array.from(new Set(nextList));
        count++;
      }
    }
    if (count > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã Merge ${selectedGenres.size} thể loại thành "${target}" (${count} mục nghệ sĩ, đồng bộ Race)`
      );
      setSelectedGenres(new Set());
      setMergeTargetName('');
    }
  }

  function handleBranch() {
    const src = branchSourceGenre.trim().toLowerCase();
    const nextBranch = branchNewName.trim().toLowerCase();
    if (!src || !nextBranch || branchSelectedArtists.size === 0) return;
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      const kl = key.toLowerCase();
      if (!branchSelectedArtists.has(kl)) continue;
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      const nextList = branchKeepOriginal
        ? [...clean, nextBranch]
        : [...clean.filter((g) => g !== src), nextBranch];
      updates[key] = Array.from(new Set(nextList));
      count++;
    }
    if (count > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã Branch "${nextBranch}" từ "${src}" cho ${count} nghệ sĩ (đồng bộ Race)`
      );
      setBranchNewName('');
      setBranchSelectedArtists(new Set());
    }
  }

  function handleFuse() {
    const fused = fuseNewName.trim().toLowerCase();
    if (selectedGenres.size < 2 || !fused) return;
    const selArr = Array.from(selectedGenres);
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      const matches =
        fuseLogic === 'and'
          ? selArr.every((g) => clean.includes(g))
          : selArr.some((g) => clean.includes(g));
      if (matches) {
        const base = fuseReplaceSources ? clean.filter((g) => !selectedGenres.has(g)) : clean;
        updates[key] = Array.from(new Set([...base, fused]));
        count++;
      }
    }
    if (count > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã Fuse [${selArr.join(fuseLogic === 'and' ? ' + ' : ' / ')}] → "${fused}" (${count} mục nghệ sĩ)`
      );
      setSelectedGenres(new Set());
      setFuseNewName('');
    }
  }

  function handleDeleteGenreGlobal(genreToDelete: string) {
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      if (clean.includes(genreToDelete)) {
        updates[key] = clean.filter((g) => g !== genreToDelete);
        count++;
      }
    }
    if (count > 0) {
      onBatchUpdateGenres(updates, `Đã xóa thể loại "${genreToDelete}" khỏi ${count} nghệ sĩ`);
    }
  }

  const branchSummary = genreSummaries.find((g) => g.genre === branchSourceGenre);

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-black/35 p-1 rounded-full border border-white/10 text-xs">
          <button
            type="button"
            onClick={() => setOpMode('merge')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              opMode === 'merge' ? 'bg-amber-400 text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Merge className="w-3.5 h-3.5" />
            Merge (Gộp thừa)
          </button>
          <button
            type="button"
            onClick={() => setOpMode('branch')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              opMode === 'branch' ? 'bg-cyan-400 text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Branch (Tách nhánh)
          </button>
          <button
            type="button"
            onClick={() => setOpMode('fuse')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              opMode === 'fuse' ? 'bg-purple-400 text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Fuse (Hòa trộn)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full text-[11px]">
            {(
              [
                { id: 'artists', label: 'Nhiều nghệ sĩ' },
                { id: 'minutes', label: 'Tổng phút nghe' },
                { id: 'name', label: 'Tên A–Z' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id)}
                className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                  sortBy === s.id ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="relative w-52">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm thể loại / nghệ sĩ..."
              className="w-full bg-black/40 border border-white/10 rounded-full pl-8 pr-3 py-1 text-xs text-white focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Operation Workbench (Merge / Branch / Fuse) */}
      <div className="p-4 rounded-2xl glass-card border border-white/15 space-y-3">
        {opMode === 'merge' && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <Merge className="w-4 h-4" />
              Merge • Chọn 2+ thể loại bên dưới để gộp thành 1 thể loại chuẩn (ảnh hưởng cả Bar Chart Race)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-400">
                Đã chọn ({selectedGenres.size}):{' '}
                <span className="text-white font-semibold">
                  {selectedGenres.size > 0 ? Array.from(selectedGenres).join(', ') : 'Chưa chọn'}
                </span>
              </span>
              <input
                type="text"
                value={mergeTargetName}
                onChange={(e) => setMergeTargetName(e.target.value)}
                placeholder="Tên thể loại đích (vd: k-pop)..."
                className="bg-black/50 border border-white/15 rounded-full px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              {selectedGenres.size > 0 && (
                <div className="flex flex-wrap gap-1">
                  {Array.from(selectedGenres).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setMergeTargetName(g)}
                      className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-amber-400/25 text-[10px] text-zinc-200 cursor-pointer"
                    >
                      Dùng "{g}"
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                disabled={selectedGenres.size < 2 || !mergeTargetName.trim()}
                onClick={handleMerge}
                className="px-4 py-1.5 rounded-full bg-amber-400 text-black text-xs font-black disabled:opacity-40 cursor-pointer"
              >
                Gộp thành 1 thể loại
              </button>
            </div>
          </div>
        )}

        {opMode === 'branch' && (
          <div className="space-y-3">
            <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
              <GitBranch className="w-4 h-4" />
              Branch • Tách 1 nhánh thể loại con từ 1 thể loại rộng (vd: tách "j-pop" hoặc "v-pop" từ "pop")
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={branchSourceGenre}
                onChange={(e) => {
                  setBranchSourceGenre(e.target.value);
                  setBranchSelectedArtists(new Set());
                }}
                className="bg-black/60 border border-white/15 rounded-full px-3 py-1.5 text-white"
              >
                <option value="">Chọn thể loại gốc để tách...</option>
                {genreSummaries.map((g) => (
                  <option key={g.genre} value={g.genre}>
                    {g.genre} ({g.artists.length} nghệ sĩ)
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={branchNewName}
                onChange={(e) => setBranchNewName(e.target.value)}
                placeholder="Tên nhánh mới (vd: j-rock)..."
                className="bg-black/50 border border-white/15 rounded-full px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400"
              />
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={branchKeepOriginal}
                  onChange={(e) => setBranchKeepOriginal(e.target.checked)}
                />
                Giữ lại cả thể loại gốc
              </label>
              <button
                type="button"
                disabled={!branchSourceGenre || !branchNewName.trim() || branchSelectedArtists.size === 0}
                onClick={handleBranch}
                className="px-4 py-1.5 rounded-full bg-cyan-400 text-black font-black disabled:opacity-40 cursor-pointer"
              >
                Tách nhánh ({branchSelectedArtists.size} nghệ sĩ)
              </button>
            </div>

            {branchSummary && (
              <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 max-h-40 overflow-y-auto flex flex-wrap gap-1.5">
                {branchSummary.artists.map((a) => {
                  const checked = branchSelectedArtists.has(a.key);
                  return (
                    <button
                      key={a.key}
                      type="button"
                      onClick={() =>
                        setBranchSelectedArtists((prev) => {
                          const next = new Set(prev);
                          if (next.has(a.key)) next.delete(a.key);
                          else next.add(a.key);
                          return next;
                        })
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border cursor-pointer ${
                        checked
                          ? 'bg-cyan-400 text-black border-cyan-300 font-bold'
                          : 'bg-white/5 text-zinc-300 border-white/10 hover:bg-white/15'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                      {a.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {opMode === 'fuse' && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              Fuse • Hòa trộn 2+ thể loại thành thể loại lai mới (vd: rock + electronic → electronic rock)
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-zinc-400">
                Đã chọn ({selectedGenres.size}):{' '}
                <span className="text-white font-semibold">
                  {selectedGenres.size > 0 ? Array.from(selectedGenres).join(' + ') : 'Chưa chọn'}
                </span>
              </span>
              <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-full">
                <button
                  type="button"
                  onClick={() => setFuseLogic('and')}
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                    fuseLogic === 'and' ? 'bg-purple-400 text-black' : 'text-zinc-300'
                  }`}
                >
                  Có CẢ 2 (AND)
                </button>
                <button
                  type="button"
                  onClick={() => setFuseLogic('or')}
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                    fuseLogic === 'or' ? 'bg-purple-400 text-black' : 'text-zinc-300'
                  }`}
                >
                  Có 1 TRONG 2 (OR)
                </button>
              </div>
              <input
                type="text"
                value={fuseNewName}
                onChange={(e) => setFuseNewName(e.target.value)}
                placeholder="Tên thể loại Fuse (vd: anime rock)..."
                className="bg-black/50 border border-white/15 rounded-full px-3 py-1.5 text-white focus:outline-none focus:border-purple-400"
              />
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fuseReplaceSources}
                  onChange={(e) => setFuseReplaceSources(e.target.checked)}
                />
                Thay thế các thể loại gốc
              </label>
              <button
                type="button"
                disabled={selectedGenres.size < 2 || !fuseNewName.trim()}
                onClick={handleFuse}
                className="px-4 py-1.5 rounded-full bg-purple-400 text-black font-black disabled:opacity-40 cursor-pointer"
              >
                Tạo Fuse
              </button>
            </div>
          </div>
        )}
      </div>

      {/* All Existing Genres Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {genreSummaries.map((g) => {
          const isSel = selectedGenres.has(g.genre);
          return (
            <div
              key={g.genre}
              onClick={() => toggleSelectGenre(g.genre)}
              className={`p-3 rounded-2xl border transition cursor-pointer flex flex-col justify-between gap-2 ${
                isSel
                  ? 'bg-purple-500/15 border-purple-400/60 ring-1 ring-purple-400/40'
                  : 'bg-white/[0.03] border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                      isSel
                        ? 'bg-purple-400 border-purple-300 text-black'
                        : 'border-white/20 text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-black text-white truncate flex items-center gap-1.5">
                      <Tag className="w-3 h-3 text-purple-300 shrink-0" />
                      {g.genre}
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {g.artists.length} nghệ sĩ
                      {g.totalMs > 0 ? ` • ${formatMinutes(g.totalMs)}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setOpMode('branch');
                      setBranchSourceGenre(g.genre);
                      setBranchSelectedArtists(new Set());
                    }}
                    className="p-1 rounded-md bg-white/5 hover:bg-cyan-500/25 text-zinc-400 hover:text-cyan-200 cursor-pointer"
                    title="Tách nhánh (Branch) từ thể loại này"
                  >
                    <GitBranch className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      handleDeleteGenreGlobal(g.genre);
                    }}
                    className="p-1 rounded-md bg-white/5 hover:bg-rose-500/25 text-zinc-400 hover:text-rose-200 cursor-pointer"
                    title="Xóa thể loại này khỏi toàn bộ nghệ sĩ"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="text-[10px] text-zinc-400 truncate">
                {g.artists
                  .slice(0, 4)
                  .map((a) => a.name)
                  .join(', ')}
                {g.artists.length > 4 ? ` +${g.artists.length - 4}` : ''}
              </div>
            </div>
          );
        })}
      </div>

      {genreSummaries.length === 0 && (
        <div className="p-8 rounded-2xl glass-card text-center text-xs text-zinc-400 flex flex-col items-center gap-2">
          <Layers className="w-6 h-6 text-zinc-500" />
          Chưa có thể loại nào khớp bộ lọc.
        </div>
      )}
    </div>
  );
}
