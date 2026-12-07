import { useMemo, useState } from 'react';
import {
  Check,
  GitBranch,
  Layers,
  Merge,
  Percent,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { HistoryStats } from '../types/history';
import type { SpotifyArtistItem } from '../types/recap';
import { formatMinutes } from '../lib/statFormat';
import {
  loadGenreWeights,
  saveGenreWeights,
  type GenreWeightPart,
} from '../lib/spotifyApi';

interface GenreManagerViewProps {
  artistGenresMap: Record<string, string[]>;
  topArtists: SpotifyArtistItem[];
  historyStats: HistoryStats | null;
  onBatchUpdateGenres: (updates: Record<string, string[]>, noticeMsg: string) => void;
  onRefreshGenres: (noticeMsg: string) => void;
}

export function GenreManagerView({
  artistGenresMap,
  topArtists,
  historyStats,
  onBatchUpdateGenres,
  onRefreshGenres,
}: GenreManagerViewProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'artists' | 'minutes' | 'name'>('artists');
  const [selectedGenres, setSelectedGenres] = useState<Set<string>>(new Set());

  // Mode panels: merge | fuse | weights | branch
  const [opMode, setOpMode] = useState<'merge' | 'fuse' | 'weights' | 'branch'>('merge');

  // Merge state (e.g. rap + hip hop -> rap/hip hop, or append into existing)
  const [mergeTargetName, setMergeTargetName] = useState('');
  const [mergeKeepOriginals, setMergeKeepOriginals] = useState(false);

  // Fuse state (e.g. pop + indie -> indie pop)
  const [fuseNewName, setFuseNewName] = useState('');
  const [fuseLogic, setFuseLogic] = useState<'and' | 'or'>('and');
  const [fuseReplaceSources, setFuseReplaceSources] = useState(true);
  const [fuseSaveSplit, setFuseSaveSplit] = useState(true);

  // Composition % Weights state (e.g. vocaloid = 60% vocaloid + 40% electronic)
  const [genreWeights, setGenreWeights] = useState<Record<string, GenreWeightPart[]>>(() =>
    loadGenreWeights()
  );
  const [weightSourceGenre, setWeightSourceGenre] = useState('');
  const [weightParts, setWeightParts] = useState<GenreWeightPart[]>([]);
  const [weightAddTarget, setWeightAddTarget] = useState('');

  // Branch state (split subset of artists from a broad genre)
  const [branchSourceGenre, setBranchSourceGenre] = useState('');
  const [branchNewName, setBranchNewName] = useState('');
  const [branchSelectedArtists, setBranchSelectedArtists] = useState<Set<string>>(new Set());
  const [branchKeepOriginal, setBranchKeepOriginal] = useState(false);

  const artistStatsByName = useMemo(() => {
    const map = new Map<string, { msPlayed: number; plays: number }>();
    for (const a of historyStats?.topArtists ?? []) {
      map.set(a.name.toLowerCase(), { msPlayed: a.msPlayed, plays: a.plays });
    }
    return map;
  }, [historyStats]);

  const artistEntries = useMemo(() => {
    const map = new Map<string, { key: string; name: string; genres: string[]; msPlayed: number }>();
    const topById = new Map<string, SpotifyArtistItem>();
    for (const a of topArtists) {
      if (a.id) topById.set(a.id.toLowerCase(), a);
      const k = a.name.toLowerCase();
      const gs =
        artistGenresMap[k] ??
        (a.id ? artistGenresMap[a.id.toLowerCase()] : undefined) ??
        a.genres ??
        [];
      map.set(k, {
        key: k,
        name: a.name,
        genres: Array.from(new Set(gs.map((g) => g.trim().toLowerCase()).filter(Boolean))),
        msPlayed: artistStatsByName.get(k)?.msPlayed ?? 0,
      });
    }
    for (const [rawKey, gs] of Object.entries(artistGenresMap)) {
      const k = rawKey.toLowerCase();
      if (k === '__genre_weights__' || topById.has(k)) continue;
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
      .filter(
        (g) => !q || g.genre.includes(q) || g.artists.some((a) => a.name.toLowerCase().includes(q))
      )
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
      const arr = Array.from(next);
      if (arr.length === 2) {
        setMergeTargetName((cur) => cur || `${arr[0]}/${arr[1]}`);
        setFuseNewName((cur) => cur || `${arr[1]} ${arr[0]}`);
      }
      return next;
    });
  }

  function openWeightEditor(genre: string) {
    setOpMode('weights');
    setWeightSourceGenre(genre);
    const existing = genreWeights[genre];
    if (existing && existing.length > 0) {
      setWeightParts(existing);
    } else {
      setWeightParts([{ target: genre, pct: 60 }, { target: 'electronic', pct: 40 }]);
    }
  }

  function handleSaveWeightRule() {
    const valid = weightParts.filter((p) => p.target.trim() && p.pct > 0);
    const sources =
      selectedGenres.size >= 2
        ? Array.from(selectedGenres)
        : weightSourceGenre.trim()
          ? [weightSourceGenre.trim().toLowerCase()]
          : [];
    if (sources.length === 0) return;
    const next = { ...genreWeights };
    for (const src of sources) {
      if (valid.length === 0) {
        delete next[src];
      } else {
        next[src] = valid.map((p) => ({ target: p.target.trim().toLowerCase(), pct: p.pct }));
      }
    }
    setGenreWeights(next);
    saveGenreWeights(next);
    onRefreshGenres(
      `Đã lưu tỉ lệ % cho ${sources.join(', ')} (${valid.map((v) => `${v.pct}% ${v.target}`).join(' + ')}) • Đã đồng bộ Race!`
    );
  }

  function handleClearWeightRule(src: string) {
    const next = { ...genreWeights };
    delete next[src];
    setGenreWeights(next);
    saveGenreWeights(next);
    if (weightSourceGenre === src) setWeightParts([]);
    onRefreshGenres(`Đã xóa tỉ lệ % của "${src}"`);
  }

  function handleMerge() {
    const targets = mergeTargetName
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (selectedGenres.size < 1 || targets.length === 0) return;
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      if (key === '__genre_weights__') continue;
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      if (clean.some((g) => selectedGenres.has(g))) {
        const base = mergeKeepOriginals ? clean : clean.filter((g) => !selectedGenres.has(g));
        updates[key] = Array.from(new Set([...base, ...targets]));
        count++;
      }
    }
    if (count > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã ${mergeKeepOriginals ? 'nối' : 'Merge'} [${Array.from(selectedGenres).join(' + ')}] → [${targets.join(', ')}] (${count} mục nghệ sĩ)`
      );
      setSelectedGenres(new Set());
      setMergeTargetName('');
    }
  }

  function handleFuse() {
    const fusedList = fuseNewName
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (selectedGenres.size < 2 || fusedList.length === 0) return;
    const selArr = Array.from(selectedGenres);
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      if (key === '__genre_weights__') continue;
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      const matches =
        fuseLogic === 'and'
          ? selArr.every((g) => clean.includes(g))
          : selArr.some((g) => clean.includes(g));
      if (matches) {
        const base = fuseReplaceSources ? clean.filter((g) => !selectedGenres.has(g)) : clean;
        updates[key] = Array.from(new Set([...base, ...fusedList]));
        count++;
      }
    }
    if (fuseSaveSplit) {
      const equalPct = Math.round(100 / selArr.length);
      const nextW = { ...genreWeights };
      for (const f of fusedList) {
        nextW[f] = selArr.map((g) => ({ target: g, pct: equalPct }));
      }
      setGenreWeights(nextW);
      saveGenreWeights(nextW);
    }
    if (count > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã Fuse [${selArr.join(' + ')}] → [${fusedList.join(', ')}] (${count} mục nghệ sĩ)`
      );
    } else {
      onRefreshGenres(`Đã tạo quy tắc Fuse [${fusedList.join(', ')}]`);
    }
    setSelectedGenres(new Set());
    setFuseNewName('');
  }

  function handleBranch() {
    const sources =
      selectedGenres.size > 0
        ? Array.from(selectedGenres)
        : branchSourceGenre.trim()
          ? [branchSourceGenre.trim().toLowerCase()]
          : [];
    const nextBranches = branchNewName
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (sources.length === 0 || nextBranches.length === 0 || branchSelectedArtists.size === 0) return;
    const srcSet = new Set(sources);
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      if (key === '__genre_weights__') continue;
      const kl = key.toLowerCase();
      if (!branchSelectedArtists.has(kl)) continue;
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      const nextList = branchKeepOriginal
        ? [...clean, ...nextBranches]
        : [...clean.filter((g) => !srcSet.has(g)), ...nextBranches];
      updates[key] = Array.from(new Set(nextList));
      count++;
    }
    if (count > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã Branch [${nextBranches.join(', ')}] từ [${sources.join(', ')}] cho ${count} nghệ sĩ`
      );
      setBranchNewName('');
      setBranchSelectedArtists(new Set());
    }
  }

  function handleDeleteGenreGlobal(genreToDelete: string) {
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      if (key === '__genre_weights__') continue;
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

  const branchSources =
    selectedGenres.size > 0
      ? Array.from(selectedGenres)
      : branchSourceGenre
        ? [branchSourceGenre]
        : [];
  const branchArtistsList = useMemo(() => {
    const map = new Map<string, { key: string; name: string; msPlayed: number }>();
    for (const src of branchSources) {
      const found = genreSummaries.find((g) => g.genre === src);
      for (const a of found?.artists ?? []) {
        if (!map.has(a.key)) map.set(a.key, a);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.msPlayed - a.msPlayed);
  }, [branchSources, genreSummaries]);

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-black/35 p-1 rounded-full border border-white/10 text-xs">
          <button
            type="button"
            onClick={() => setOpMode('merge')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-bold cursor-pointer ${
              opMode === 'merge' ? 'bg-amber-400 text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Merge className="w-3.5 h-3.5" />
            Merge (rap + hip hop → rap/hip hop)
          </button>
          <button
            type="button"
            onClick={() => setOpMode('fuse')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-bold cursor-pointer ${
              opMode === 'fuse' ? 'bg-purple-400 text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Fuse (pop + indie → indie pop)
          </button>
          <button
            type="button"
            onClick={() => setOpMode('weights')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-bold cursor-pointer ${
              opMode === 'weights' ? 'bg-emerald-400 text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Percent className="w-3.5 h-3.5" />
            Tỉ lệ % (vd: vocaloid = 40% electronic)
          </button>
          <button
            type="button"
            onClick={() => setOpMode('branch')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-bold cursor-pointer ${
              opMode === 'branch' ? 'bg-cyan-400 text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Branch (Tách nghệ sĩ)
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

          <div className="relative w-48">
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

      {/* Operation Workbench */}
      <div className="p-4 rounded-2xl glass-card border border-white/15 space-y-3">
        {opMode === 'merge' && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <Merge className="w-4 h-4" />
              Merge • Chọn 2+ thể loại trùng/gần nghĩa (vd: rap + hip hop) để gộp thành 1 thể loại (vd: rap/hip hop)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-400">
                Đã chọn ({selectedGenres.size}):{' '}
                <span className="text-white font-semibold">
                  {selectedGenres.size > 0 ? Array.from(selectedGenres).join(' + ') : 'Tick các thẻ bên dưới'}
                </span>
              </span>
              <input
                type="text"
                value={mergeTargetName}
                onChange={(e) => setMergeTargetName(e.target.value)}
                placeholder="Tên gộp / đích (vd: rap/hip hop, hoặc nhiều tên cách dấu phẩy)..."
                className="w-64 bg-black/50 border border-white/15 rounded-full px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setMergeTargetName(e.target.value);
                }}
                className="bg-black/60 border border-white/15 rounded-full px-2.5 py-1.5 text-xs text-zinc-200 max-w-[180px]"
              >
                <option value="">Hoặc nối vào thể loại hiện có...</option>
                {genreSummaries.map((g) => (
                  <option key={g.genre} value={g.genre}>
                    {g.genre} ({g.artists.length})
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mergeKeepOriginals}
                  onChange={(e) => setMergeKeepOriginals(e.target.checked)}
                />
                Giữ thẻ cũ (chỉ nối thêm)
              </label>
              <button
                type="button"
                disabled={selectedGenres.size < 1 || !mergeTargetName.trim()}
                onClick={handleMerge}
                className="px-4 py-1.5 rounded-full bg-amber-400 text-black text-xs font-black disabled:opacity-40 cursor-pointer"
              >
                {mergeKeepOriginals ? 'Nối vào đích' : 'Gộp (Merge)'}
              </button>
            </div>
          </div>
        )}

        {opMode === 'fuse' && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              Fuse • Hòa trộn 2+ thể loại thành thể loại lai mới (vd: pop + indie → indie pop)
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-zinc-400">
                Đã chọn ({selectedGenres.size}):{' '}
                <span className="text-white font-semibold">
                  {selectedGenres.size > 0 ? Array.from(selectedGenres).join(' + ') : 'Tick các thẻ bên dưới'}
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
                placeholder="Tên Fuse (vd: indie pop, hoặc cách nhau dấu phẩy)..."
                className="w-60 bg-black/50 border border-white/15 rounded-full px-3 py-1.5 text-white focus:outline-none focus:border-purple-400"
              />
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setFuseNewName(e.target.value);
                }}
                className="bg-black/60 border border-white/15 rounded-full px-2.5 py-1.5 text-zinc-200 max-w-[170px]"
              >
                <option value="">Hoặc nối vào hiện có...</option>
                {genreSummaries.map((g) => (
                  <option key={g.genre} value={g.genre}>
                    {g.genre}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fuseReplaceSources}
                  onChange={(e) => setFuseReplaceSources(e.target.checked)}
                />
                Thay thế thẻ gốc
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fuseSaveSplit}
                  onChange={(e) => setFuseSaveSplit(e.target.checked)}
                />
                Chia đều % cho Race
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

        {opMode === 'weights' && (
          <div className="space-y-3">
            <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
              <Percent className="w-4 h-4" />
              Cấu hình tỉ lệ % thành phần (vd: vocaloid = 60% vocaloid + 40% electronic — chia phút nghe trong Bar Chart Race & Screen Time)
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={weightSourceGenre}
                onChange={(e) => openWeightEditor(e.target.value)}
                className="bg-black/60 border border-white/15 rounded-full px-3 py-1.5 text-white"
              >
                <option value="">Chọn thể loại để chia %...</option>
                {genreSummaries.map((g) => (
                  <option key={g.genre} value={g.genre}>
                    {g.genre} ({g.artists.length} nghệ sĩ)
                  </option>
                ))}
              </select>

              {weightSourceGenre && (
                <>
                  <input
                    type="text"
                    value={weightAddTarget}
                    onChange={(e) => setWeightAddTarget(e.target.value)}
                    placeholder="+ thêm thành phần (vd: electronic)..."
                    className="bg-black/50 border border-white/15 rounded-full px-3 py-1.5 text-white focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const t = weightAddTarget.trim().toLowerCase();
                      if (!t) return;
                      if (!weightParts.some((p) => p.target === t)) {
                        setWeightParts((prev) => [...prev, { target: t, pct: 25 }]);
                      }
                      setWeightAddTarget('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Thêm
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveWeightRule}
                    className="px-4 py-1.5 rounded-full bg-emerald-400 text-black font-black cursor-pointer"
                  >
                    Lưu tỉ lệ % (Đồng bộ Race)
                  </button>
                </>
              )}
            </div>

            {weightSourceGenre && weightParts.length > 0 && (
              <div className="p-3 rounded-xl bg-black/35 border border-white/10 space-y-2">
                {(() => {
                  const totalPct = weightParts.reduce((s, p) => s + p.pct, 0) || 1;
                  return weightParts.map((part, idx) => (
                    <div key={part.target} className="flex items-center gap-3 text-xs">
                      <span className="w-32 truncate font-bold text-white">{part.target}</span>
                      <input
                        type="range"
                        min={5}
                        max={100}
                        step={5}
                        value={part.pct}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setWeightParts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, pct: v } : x))
                          );
                        }}
                        className="flex-1 accent-emerald-400 cursor-pointer"
                      />
                      <span className="w-24 text-right font-mono text-emerald-300 font-bold">
                        {part.pct}% ({Math.round((part.pct / totalPct) * 100)}% thực)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setWeightParts((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-zinc-500 hover:text-rose-300 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ));
                })()}
              </div>
            )}

            {/* Existing saved % rules */}
            {Object.keys(genreWeights).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {Object.entries(genreWeights).map(([src, parts]) => (
                  <div
                    key={src}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-200"
                  >
                    <span
                      onClick={() => openWeightEditor(src)}
                      className="font-bold cursor-pointer hover:underline"
                    >
                      {src} = {parts.map((p) => `${p.pct}% ${p.target}`).join(' + ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleClearWeightRule(src)}
                      className="hover:text-rose-300 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {opMode === 'branch' && (
          <div className="space-y-3">
            <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
              <GitBranch className="w-4 h-4" />
              Branch • Tách một nhóm nghệ sĩ từ thể loại rộng sang nhánh con mới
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
                <option value="">Chọn thể loại gốc...</option>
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
                placeholder="Tên nhánh (2+ tên cách dấu phẩy)..."
                className="w-56 bg-black/50 border border-white/15 rounded-full px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400"
              />
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setBranchNewName(e.target.value);
                }}
                className="bg-black/60 border border-white/15 rounded-full px-2.5 py-1.5 text-zinc-200 max-w-[170px]"
              >
                <option value="">Hoặc nối vào hiện có...</option>
                {genreSummaries.map((g) => (
                  <option key={g.genre} value={g.genre}>
                    {g.genre}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={branchKeepOriginal}
                  onChange={(e) => setBranchKeepOriginal(e.target.checked)}
                />
                Giữ lại thể loại gốc
              </label>
              <button
                type="button"
                disabled={branchSources.length === 0 || !branchNewName.trim() || branchSelectedArtists.size === 0}
                onClick={handleBranch}
                className="px-4 py-1.5 rounded-full bg-cyan-400 text-black font-black disabled:opacity-40 cursor-pointer"
              >
                Tách nhánh ({branchSelectedArtists.size})
              </button>
            </div>

            {branchArtistsList.length > 0 && (
              <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 max-h-40 overflow-y-auto flex flex-wrap gap-1.5">
                {branchArtistsList.map((a) => {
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
      </div>

      {/* All Existing Genres Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {genreSummaries.map((g) => {
          const isSel = selectedGenres.has(g.genre);
          const weightRule = genreWeights[g.genre];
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
                      openWeightEditor(g.genre);
                    }}
                    className="p-1 rounded-md bg-white/5 hover:bg-emerald-500/25 text-zinc-400 hover:text-emerald-200 cursor-pointer"
                    title="Chỉnh tỉ lệ % thành phần (vd: 40% electronic)"
                  >
                    <Percent className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setOpMode('branch');
                      setBranchSourceGenre(g.genre);
                      setBranchSelectedArtists(new Set());
                    }}
                    className="p-1 rounded-md bg-white/5 hover:bg-cyan-500/25 text-zinc-400 hover:text-cyan-200 cursor-pointer"
                    title="Tách nhánh (Branch)"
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
                    title="Xóa thể loại này"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {weightRule && weightRule.length > 0 && (
                <div className="text-[10px] text-emerald-300 font-semibold truncate">
                  {weightRule.map((p) => `${p.pct}% ${p.target}`).join(' + ')}
                </div>
              )}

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
