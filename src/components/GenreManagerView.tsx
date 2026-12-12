import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Flame,
  FolderTree,
  GitBranch,
  Layers,
  LayoutGrid,
  Merge,
  Percent,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { HistoryStats } from '../types/history';
import type { SpotifyArtistItem, SpotifyTrackItem } from '../types/recap';
import { formatMinutes } from '../lib/statFormat';
import { estimateTrackMood, getSkipMetrics, getTrackTags } from '../lib/mixAnalysis';
import { getTrackAudioKey, useAudioAnalysisCache } from '../lib/audioWaveform';
import { getTrackUserMeta, useTrackUserMetaMap } from '../lib/userTrackMeta';
import {
  CANONICAL_GENRES,
  findStandardizableAliases,
  getCanonicalDef,
  getGenreParent,
  getGenreParents,
  isGenreMetaKey,
  isNonMusicalIdentityTag,
  loadGenreParentMap,
  normalizeGenreName,
  saveGenreParentMap,
  type GenreParentValue,
} from '../lib/genreOntology';
import {
  loadGenreAllocationMode,
  loadGenreWeights,
  saveGenreAllocationMode,
  saveGenreWeights,
  type GenreAllocationMode,
  type GenreWeightPart,
} from '../lib/spotifyApi';

interface GenreManagerViewProps {
  artistGenresMap: Record<string, string[]>;
  topArtists: SpotifyArtistItem[];
  topTracks?: SpotifyTrackItem[];
  likedTracks?: SpotifyTrackItem[];
  historyStats: HistoryStats | null;
  onBatchUpdateGenres: (updates: Record<string, string[]>, noticeMsg: string) => void;
  onRefreshGenres: (noticeMsg: string) => void;
}

interface GenreSummary {
  genre: string;
  artists: Array<{ key: string; name: string; msPlayed: number }>;
  totalMs: number;
  trackCount: number;
  avgEnergy: number;
  hasRealTracks: boolean;
  peakCount: number;
  midCount: number;
  chillCount: number;
  avgBpm: number | null;
  parent: string | null;
}

interface TreeNode {
  genre: string;
  summary: GenreSummary | null; // null if virtual root group with 0 direct artists
  children: TreeNode[];
  subtreeArtists: number;
  subtreeTotalMs: number;
  subtreeAvgEnergy: number;
}

function energyColorClass(energy: number): string {
  if (energy >= 80) return 'text-rose-300 bg-rose-500/20 border-rose-400/40';
  if (energy >= 64) return 'text-amber-300 bg-amber-500/20 border-amber-400/35';
  if (energy >= 44) return 'text-cyan-300 bg-cyan-500/20 border-cyan-400/35';
  return 'text-indigo-300 bg-indigo-500/20 border-indigo-400/35';
}

function energyBarBg(energy: number): string {
  if (energy >= 80) return 'from-amber-400 to-rose-500';
  if (energy >= 64) return 'from-emerald-400 to-amber-400';
  if (energy >= 44) return 'from-cyan-400 to-emerald-400';
  return 'from-indigo-500 to-cyan-400';
}

function moodTierLabel(energy: number): string {
  if (energy >= 85) return 'S • Cực cháy';
  if (energy >= 68) return 'A • Cao trào';
  if (energy >= 48) return 'B • Vừa';
  if (energy >= 28) return 'C • Nhẹ';
  return 'D • Siêu trầm';
}

export function GenreManagerView({
  artistGenresMap,
  topArtists,
  topTracks = [],
  likedTracks = [],
  historyStats,
  onBatchUpdateGenres,
  onRefreshGenres,
}: GenreManagerViewProps) {
  const [viewMode, setViewMode] = useState<'tree' | 'grid'>('tree');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'artists' | 'minutes' | 'mood' | 'name'>('minutes');
  const [allocMode, setAllocMode] = useState<GenreAllocationMode>(() => loadGenreAllocationMode());
  const [selectedGenres, setSelectedGenres] = useState<Set<string>>(new Set());
  const [activeGenre, setActiveGenre] = useState<string>('');
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set());

  // Inspector tool tab
  const [inspectorTool, setInspectorTool] = useState<'overview' | 'merge' | 'fuse' | 'weights' | 'branch'>(
    'overview'
  );

  // Ontology parent overrides
  const [parentMap, setParentMap] = useState<Record<string, GenreParentValue>>(() =>
    loadGenreParentMap()
  );

  // Merge state
  const [mergeTargetName, setMergeTargetName] = useState('');
  const [mergeKeepOriginals, setMergeKeepOriginals] = useState(false);

  // Fuse state
  const [fuseNewName, setFuseNewName] = useState('');
  const [fuseLogic, setFuseLogic] = useState<'and' | 'or'>('and');
  const [fuseReplaceSources, setFuseReplaceSources] = useState(true);
  const [fuseSaveSplit, setFuseSaveSplit] = useState(true);

  // % Weights state
  const [genreWeights, setGenreWeights] = useState<Record<string, GenreWeightPart[]>>(() =>
    loadGenreWeights()
  );
  const [weightParts, setWeightParts] = useState<GenreWeightPart[]>([]);
  const [weightAddTarget, setWeightAddTarget] = useState('');
  const [weightEditingGenre, setWeightEditingGenre] = useState('');

  // Branch state
  const [branchNewName, setBranchNewName] = useState('');
  const [branchSelectedArtists, setBranchSelectedArtists] = useState<Set<string>>(new Set());
  const [branchKeepOriginal, setBranchKeepOriginal] = useState(false);

  const audioCache = useAudioAnalysisCache();
  const userMetaMap = useTrackUserMetaMap();

  const aliasClusters = useMemo(
    () => findStandardizableAliases(artistGenresMap),
    [artistGenresMap]
  );

  const artistStatsByName = useMemo(() => {
    const map = new Map<string, { msPlayed: number; plays: number }>();
    for (const a of historyStats?.topArtists ?? []) {
      map.set(a.name.toLowerCase(), { msPlayed: a.msPlayed, plays: a.plays });
    }
    return map;
  }, [historyStats]);

  // Deduplicated tracks for accurate per-genre Avg Mood & BPM computation
  const analyzedTracks = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      track: SpotifyTrackItem;
      energy: number;
      bucket: 'peak' | 'mid' | 'chill';
      bpm: number | null;
      tags: string[];
    }> = [];
    for (const tr of [...topTracks, ...likedTracks]) {
      if (!tr?.uri || seen.has(tr.uri)) continue;
      seen.add(tr.uri);
      const userMeta = getTrackUserMeta(tr, userMetaMap);
      const audio = audioCache[getTrackAudioKey(tr)];
      const skip = getSkipMetrics(tr, historyStats);
      const tags = getTrackTags(tr, artistGenresMap, userMeta);
      const mood = estimateTrackMood(tr, tags, skip, { audio, userMeta });
      const energy =
        typeof userMeta?.manualEnergy === 'number' ? userMeta.manualEnergy : mood.energy;
      const bucket = energy >= 68 ? 'peak' : energy <= 42 ? 'chill' : 'mid';
      list.push({ track: tr, energy, bucket, bpm: mood.bpm ?? null, tags });
    }
    return list;
  }, [topTracks, likedTracks, userMetaMap, audioCache, historyStats, artistGenresMap]);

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
      if (isGenreMetaKey(k) || topById.has(k)) continue;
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

  const allGenreSummaries = useMemo<GenreSummary[]>(() => {
    const trackMetrics = new Map<
      string,
      { sumE: number; count: number; peak: number; mid: number; chill: number; sumBpm: number; bpmCount: number }
    >();
    for (const item of analyzedTracks) {
      for (const g of item.tags) {
        const cur = trackMetrics.get(g) ?? {
          sumE: 0,
          count: 0,
          peak: 0,
          mid: 0,
          chill: 0,
          sumBpm: 0,
          bpmCount: 0,
        };
        cur.sumE += item.energy;
        cur.count += 1;
        if (item.bucket === 'peak') cur.peak += 1;
        else if (item.bucket === 'chill') cur.chill += 1;
        else cur.mid += 1;
        if (item.bpm) {
          cur.sumBpm += item.bpm;
          cur.bpmCount += 1;
        }
        trackMetrics.set(g, cur);
      }
    }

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

    return Array.from(acc.values()).map((entry) => {
      const tm = trackMetrics.get(entry.genre);
      const canon = getCanonicalDef(entry.genre);
      const avgEnergy =
        tm && tm.count > 0 ? Math.round(tm.sumE / tm.count) : canon?.typicalEnergy ?? 55;
      return {
        genre: entry.genre,
        artists: entry.artists.sort((a, b) => b.msPlayed - a.msPlayed),
        totalMs: entry.totalMs,
        trackCount: tm?.count ?? 0,
        avgEnergy,
        hasRealTracks: Boolean(tm && tm.count > 0),
        peakCount: tm?.peak ?? 0,
        midCount: tm?.mid ?? 0,
        chillCount: tm?.chill ?? 0,
        avgBpm: tm && tm.bpmCount > 0 ? Math.round(tm.sumBpm / tm.bpmCount) : null,
        parent: getGenreParent(entry.genre, parentMap),
      };
    });
  }, [artistEntries, analyzedTracks, parentMap]);

  const summaryByGenre = useMemo(() => {
    const map = new Map<string, GenreSummary>();
    for (const s of allGenreSummaries) map.set(s.genre, s);
    return map;
  }, [allGenreSummaries]);

  const filteredSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allGenreSummaries
      .filter(
        (g) => !q || g.genre.includes(q) || g.artists.some((a) => a.name.toLowerCase().includes(q))
      )
      .sort((a, b) => {
        if (sortBy === 'minutes') return b.totalMs - a.totalMs || b.artists.length - a.artists.length;
        if (sortBy === 'mood') return b.avgEnergy - a.avgEnergy || b.artists.length - a.artists.length;
        if (sortBy === 'name') return a.genre.localeCompare(b.genre);
        return b.artists.length - a.artists.length || b.totalMs - a.totalMs;
      });
  }, [allGenreSummaries, search, sortBy]);

  // Build visual Tree hierarchy (Root families -> Branches -> Sub-branches)
  const genreTree = useMemo<TreeNode[]>(() => {
    const q = search.trim().toLowerCase();
    const visibleSet = new Set(filteredSummaries.map((s) => s.genre));

    // Include intermediate canonical parents so sub-branches group cleanly even if parent has 0 direct artists
    const nodesToInclude = new Set<string>(visibleSet);
    for (const g of visibleSet) {
      const queue = [...getGenreParents(g, parentMap)];
      const visited = new Set<string>([g]);
      while (queue.length > 0 && visited.size < 16) {
        const cur = queue.shift()!;
        if (!cur || visited.has(cur)) continue;
        visited.add(cur);
        if (!q || cur.includes(q) || summaryByGenre.has(cur) || visibleSet.has(g)) {
          nodesToInclude.add(cur);
        }
        for (const gp of getGenreParents(cur, parentMap)) {
          if (!visited.has(gp)) queue.push(gp);
        }
      }
    }

    const childrenByParent = new Map<string | null, string[]>();
    for (const g of nodesToInclude) {
      const parents = getGenreParents(g, parentMap).filter(
        (p) => p !== g && nodesToInclude.has(p)
      );
      if (parents.length === 0) {
        const arr = childrenByParent.get(null) ?? [];
        arr.push(g);
        childrenByParent.set(null, arr);
      } else {
        for (const p of parents) {
          const arr = childrenByParent.get(p) ?? [];
          if (!arr.includes(g)) arr.push(g);
          childrenByParent.set(p, arr);
        }
      }
    }

    const buildNode = (genre: string, ancestors: Set<string>): TreeNode => {
      const summary = summaryByGenre.get(genre) ?? null;
      const rawChildren = (childrenByParent.get(genre) ?? []).filter((c) => !ancestors.has(c));
      const nextAnc = new Set(ancestors);
      nextAnc.add(genre);
      const childNodes = rawChildren.map((c) => buildNode(c, nextAnc));

      childNodes.sort((a, b) => {
        if (sortBy === 'name') return a.genre.localeCompare(b.genre);
        if (sortBy === 'mood') return b.subtreeAvgEnergy - a.subtreeAvgEnergy;
        if (sortBy === 'artists') return b.subtreeArtists - a.subtreeArtists;
        return b.subtreeTotalMs - a.subtreeTotalMs || b.subtreeArtists - a.subtreeArtists;
      });

      const directMs = summary?.totalMs ?? 0;
      const directArtists = summary?.artists.length ?? 0;
      const childMs = childNodes.reduce((s, c) => s + c.subtreeTotalMs, 0);
      const childArtists = childNodes.reduce((s, c) => s + c.subtreeArtists, 0);

      // Energy aggregation weighted by direct + children track/artist presence
      const energySamples: number[] = [];
      if (summary) energySamples.push(summary.avgEnergy);
      for (const c of childNodes) energySamples.push(c.subtreeAvgEnergy);
      const subtreeAvgEnergy =
        energySamples.length > 0
          ? Math.round(energySamples.reduce((a, b) => a + b, 0) / energySamples.length)
          : getCanonicalDef(genre)?.typicalEnergy ?? 55;

      return {
        genre,
        summary,
        children: childNodes,
        subtreeArtists: directArtists + childArtists,
        subtreeTotalMs: directMs + childMs,
        subtreeAvgEnergy,
      };
    };

    const roots = (childrenByParent.get(null) ?? []).map((r) => buildNode(r, new Set()));
    roots.sort((a, b) => {
      if (sortBy === 'name') return a.genre.localeCompare(b.genre);
      if (sortBy === 'mood') return b.subtreeAvgEnergy - a.subtreeAvgEnergy;
      if (sortBy === 'artists') return b.subtreeArtists - a.subtreeArtists;
      return b.subtreeTotalMs - a.subtreeTotalMs || b.subtreeArtists - a.subtreeArtists;
    });
    return roots;
  }, [filteredSummaries, summaryByGenre, parentMap, search, sortBy]);

  const resolvedActiveGenre =
    (activeGenre && (summaryByGenre.has(activeGenre) || CANONICAL_GENRES.some((c) => c.id === activeGenre))
      ? activeGenre
      : allGenreSummaries[0]?.genre) ?? '';
  const activeSummary = resolvedActiveGenre ? summaryByGenre.get(resolvedActiveGenre) ?? null : null;

  const allParentChoices = useMemo(() => {
    const set = new Set<string>([
      ...CANONICAL_GENRES.map((c) => c.id),
      ...allGenreSummaries.map((s) => s.genre),
    ]);
    return Array.from(set).sort();
  }, [allGenreSummaries]);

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
      if (arr.length >= 2 && inspectorTool === 'overview') {
        setInspectorTool('merge');
      }
      return next;
    });
  }

  function handleStandardizeAliases() {
    if (aliasClusters.length === 0) return;
    const updates: Record<string, string[]> = {};
    let changedArtists = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      if (isGenreMetaKey(key)) continue;
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      const next = Array.from(new Set(clean.map((g) => normalizeGenreName(g)).filter(Boolean)));
      if (JSON.stringify(clean) !== JSON.stringify(next)) {
        updates[key] = next;
        changedArtists++;
      }
    }
    if (changedArtists > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã chuẩn hóa ${aliasClusters.length} nhóm thẻ trùng trên ${changedArtists} mục nghệ sĩ!`
      );
    }
  }

  function openWeightEditor(genre: string) {
    setActiveGenre(genre);
    setWeightEditingGenre(genre);
    setInspectorTool('weights');
    const existing = genreWeights[genre];
    const canon = getCanonicalDef(genre);
    if (existing && existing.length > 0) {
      setWeightParts(existing);
    } else if (canon?.defaultWeights?.length) {
      setWeightParts(canon.defaultWeights);
    } else {
      const p = getGenreParent(genre, parentMap) || 'electronic';
      setWeightParts([
        { target: genre, pct: 60 },
        { target: p === genre ? 'pop' : p, pct: 40 },
      ]);
    }
  }

  function handleSaveWeightRule() {
    const targetSrc = weightEditingGenre || resolvedActiveGenre;
    const valid = weightParts.filter((p) => p.target.trim() && p.pct > 0);
    const sources =
      selectedGenres.size >= 2
        ? Array.from(selectedGenres)
        : targetSrc
          ? [targetSrc]
          : [];
    if (sources.length === 0) return;
    const next = { ...genreWeights };
    for (const src of sources) {
      if (valid.length === 0) delete next[src];
      else next[src] = valid.map((p) => ({ target: p.target.trim().toLowerCase(), pct: p.pct }));
    }
    setGenreWeights(next);
    saveGenreWeights(next);
    onRefreshGenres(
      `Đã lưu tỉ lệ % cho ${sources.join(', ')} (${valid.map((v) => `${v.pct}% ${v.target}`).join(' + ')})`
    );
  }

  function handleClearWeightRule(src: string) {
    const next = { ...genreWeights };
    delete next[src];
    setGenreWeights(next);
    saveGenreWeights(next);
    if ((weightEditingGenre || resolvedActiveGenre) === src) setWeightParts([]);
    onRefreshGenres(`Đã xóa tỉ lệ % của "${src}"`);
  }

  function handleMerge() {
    const targets = mergeTargetName
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const sources =
      selectedGenres.size > 0
        ? selectedGenres
        : resolvedActiveGenre
          ? new Set([resolvedActiveGenre])
          : new Set<string>();
    if (sources.size < 1 || targets.length === 0) return;
    const updates: Record<string, string[]> = {};
    let count = 0;
    for (const [key, gs] of Object.entries(artistGenresMap)) {
      if (isGenreMetaKey(key)) continue;
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      if (clean.some((g) => sources.has(g))) {
        const base = mergeKeepOriginals ? clean : clean.filter((g) => !sources.has(g));
        updates[key] = Array.from(new Set([...base, ...targets]));
        count++;
      }
    }
    if (count > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã ${mergeKeepOriginals ? 'nối' : 'Merge'} [${Array.from(sources).join(' + ')}] → [${targets.join(', ')}] (${count} mục)`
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
      if (isGenreMetaKey(key)) continue;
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
      const nextP = { ...parentMap };
      for (const f of fusedList) {
        nextW[f] = selArr.map((g) => ({ target: g, pct: equalPct }));
        nextP[f] = selArr.slice(0, 2); // Nest fused genre under its parent branches on the Tree!
      }
      setGenreWeights(nextW);
      saveGenreWeights(nextW);
      setParentMap(nextP);
      saveGenreParentMap(nextP);
    }
    if (count > 0) {
      onBatchUpdateGenres(
        updates,
        `Đã Fuse [${selArr.join(' + ')}] → [${fusedList.join(', ')}] (${count} mục)`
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
        : resolvedActiveGenre
          ? [resolvedActiveGenre]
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
      if (isGenreMetaKey(key)) continue;
      const kl = key.toLowerCase();
      if (!branchSelectedArtists.has(kl)) continue;
      const clean = (gs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
      const nextList = branchKeepOriginal
        ? [...clean, ...nextBranches]
        : [...clean.filter((g) => !srcSet.has(g)), ...nextBranches];
      updates[key] = Array.from(new Set(nextList));
      count++;
    }
    // Automatically attach new sub-branches under sources[0] on the Genre Tree!
    const nextP = { ...parentMap };
    for (const nb of nextBranches) {
      if (!Object.prototype.hasOwnProperty.call(nextP, nb)) {
        nextP[nb] = sources[0];
      }
    }
    setParentMap(nextP);
    saveGenreParentMap(nextP);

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
      if (isGenreMetaKey(key)) continue;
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
      : resolvedActiveGenre
        ? [resolvedActiveGenre]
        : [];
  const branchArtistsList = useMemo(() => {
    const map = new Map<string, { key: string; name: string; msPlayed: number }>();
    for (const src of branchSources) {
      const found = summaryByGenre.get(src);
      for (const a of found?.artists ?? []) {
        if (!map.has(a.key)) map.set(a.key, a);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.msPlayed - a.msPlayed);
  }, [branchSources, summaryByGenre]);

  function renderTreeNode(node: TreeNode, depth = 0, pathPrefix = '') {
    const nodePath = pathPrefix ? `${pathPrefix}/${node.genre}` : node.genre;
    const isSel = selectedGenres.has(node.genre);
    const isActive = resolvedActiveGenre === node.genre;
    const isCollapsed = collapsedNodes.has(node.genre);
    const hasChildren = node.children.length > 0;
    const energy = node.summary?.avgEnergy ?? node.subtreeAvgEnergy;
    const weightRule = genreWeights[node.genre];
    const parents = getGenreParents(node.genre, parentMap);
    const directArtists = node.summary?.artists.length ?? 0;

    return (
      <div key={nodePath} className="space-y-1">
        <div
          onClick={() => {
            setActiveGenre(node.genre);
            setWeightEditingGenre(node.genre);
          }}
          className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2.5 rounded-xl border transition cursor-pointer ${
            isActive
              ? 'bg-purple-500/20 border-purple-400/65 ring-1 ring-purple-400/40'
              : isSel
                ? 'bg-amber-400/10 border-amber-400/45'
                : 'bg-white/[0.03] border-white/[0.08] hover:border-white/25'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCollapsedNodes((prev) => {
                    const next = new Set(prev);
                    if (next.has(node.genre)) next.delete(node.genre);
                    else next.add(node.genre);
                    return next;
                  });
                }}
                className="p-0.5 rounded hover:bg-white/10 text-zinc-400 shrink-0 cursor-pointer"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4 shrink-0 text-center text-zinc-600">•</span>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSelectGenre(node.genre);
              }}
              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                isSel
                  ? 'bg-amber-400 border-amber-300 text-black'
                  : 'border-white/25 text-transparent hover:border-white/50'
              }`}
              title="Tick để Merge / Fuse nhiều thể loại"
            >
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs sm:text-sm font-black text-white truncate">
                  {node.genre}
                </span>
                {depth === 0 && hasChildren && (
                  <span className="px-1.5 py-0.2 rounded bg-white/10 text-[9px] text-zinc-300 font-bold">
                    Họ gốc • {node.children.length} nhánh
                  </span>
                )}
                {parents.length >= 2 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-purple-500/20 border border-purple-400/35 text-[9px] text-purple-200 font-semibold">
                    ⇄ ghép {parents.join(' + ')}
                  </span>
                )}
                {weightRule && weightRule.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[9px] text-emerald-200 font-bold">
                    {weightRule.map((p) => `${p.pct}% ${p.target}`).join(' + ')}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-zinc-400 truncate">
                {directArtists > 0
                  ? `${directArtists} nghệ sĩ`
                  : 'Nhóm cha tổng hợp'}
                {node.summary?.trackCount ? ` • ${node.summary.trackCount} bài` : ''}
                {node.subtreeTotalMs > 0 ? ` • ${formatMinutes(node.subtreeTotalMs)}` : ''}
              </div>
            </div>
          </div>

          {/* Mood Average Bar + Score */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 w-24">
              <div className="flex-1 h-1.5 rounded-full bg-black/50 overflow-hidden">
                <div
                  style={{ width: `${energy}%` }}
                  className={`h-full rounded-full bg-gradient-to-r ${energyBarBg(energy)}`}
                />
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black border tabular-nums ${energyColorClass(
                energy
              )}`}
              title={
                node.summary?.hasRealTracks
                  ? `Mood TB từ ${node.summary.trackCount} bài trong thư viện`
                  : 'Mood ước lượng theo hệ thống chuẩn'
              }
            >
              ⚡ {energy}
            </span>
          </div>
        </div>

        {hasChildren && !isCollapsed && (
          <div className="ml-4 sm:ml-6 pl-3 border-l border-white/15 space-y-1">
            {node.children.map((ch) => renderTreeNode(ch, depth + 1, nodePath))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Standardization Alert Banner (if alias duplicates detected) */}
      {aliasClusters.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/35 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-bold text-amber-200 flex items-center gap-1.5">
              <Wand2 className="w-4 h-4" />
              Phát hiện {aliasClusters.length} nhóm thể loại trùng tên / chưa chuẩn hóa
            </div>
            <div className="text-[11px] text-zinc-300 flex flex-wrap gap-2">
              {aliasClusters.slice(0, 4).map((c) => (
                <span key={c.canonical} className="px-2 py-0.5 rounded bg-black/40 border border-white/10">
                  {c.variants.join(' / ')} → <span className="text-amber-300 font-bold">{c.canonical}</span>
                </span>
              ))}
              {aliasClusters.length > 4 && <span>+{aliasClusters.length - 4} nhóm khác</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={handleStandardizeAliases}
            className="px-4 py-1.5 rounded-full bg-amber-400 text-black text-xs font-black hover:brightness-110 cursor-pointer shrink-0"
          >
            Chuẩn hóa tự động ({aliasClusters.length})
          </button>
        </div>
      )}

      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-black/35 p-1 rounded-full border border-white/10 text-xs">
          <button
            type="button"
            onClick={() => setViewMode('tree')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              viewMode === 'tree'
                ? 'bg-purple-400 text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5" />
            Cây Thể loại (Tree)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              viewMode === 'grid'
                ? 'bg-[var(--accent-primary)] text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Thẻ &amp; Danh sách ({filteredSummaries.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full border border-white/10 text-[10px]">
            <span className="text-zinc-400 px-1.5 font-semibold">Race:</span>
            {(
              [
                { id: 'primary_60_40', label: '★ Chính 60% + Phụ 40%' },
                { id: 'primary_100', label: '★ Chỉ Chính 100%' },
                { id: 'equal', label: 'Chia đều 1/N' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setAllocMode(m.id);
                  saveGenreAllocationMode(m.id);
                  onRefreshGenres(`Đã đổi chế độ chia thể loại Race: ${m.label}`);
                }}
                className={`px-2 py-0.5 rounded-full font-bold cursor-pointer ${
                  allocMode === m.id ? 'bg-amber-400 text-black' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full text-[11px]">
            {(
              [
                { id: 'minutes', label: 'Phút nghe' },
                { id: 'mood', label: 'Mood cao' },
                { id: 'artists', label: 'Nghệ sĩ' },
                { id: 'name', label: 'A–Z' },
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
              className="w-full bg-black/40 border border-white/10 rounded-full pl-8 pr-3 py-1 text-xs text-white focus:border-purple-400 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Main Split: Left Tree/Grid + Right Sticky Visual Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Visual Tree or Cards */}
        <div className="lg:col-span-7 space-y-2">
          {viewMode === 'tree' ? (
            <div className="p-3.5 rounded-2xl glass-card space-y-2">
              <div className="flex items-center justify-between text-[11px] text-zinc-400 pb-1 border-b border-white/[0.06]">
                <span>
                  Bấm vào nhánh để xem <span className="text-white font-semibold">Mood TB</span> &amp; sửa • Tick checkbox để <span className="text-amber-300 font-semibold">Merge / Fuse</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedNodes((prev) =>
                      prev.size > 0 ? new Set() : new Set(genreTree.map((r) => r.genre))
                    )
                  }
                  className="text-purple-300 hover:underline cursor-pointer"
                >
                  {collapsedNodes.size > 0 ? 'Mở tất cả nhánh' : 'Thu gọn gốc'}
                </button>
              </div>
              {genreTree.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-400">
                  Chưa có thể loại nào khớp bộ lọc.
                </div>
              ) : (
                <div className="space-y-1.5">{genreTree.map((root) => renderTreeNode(root, 0))}</div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredSummaries.map((g) => {
                const isSel = selectedGenres.has(g.genre);
                const isActive = resolvedActiveGenre === g.genre;
                const weightRule = genreWeights[g.genre];
                return (
                  <div
                    key={g.genre}
                    onClick={() => {
                      setActiveGenre(g.genre);
                      setWeightEditingGenre(g.genre);
                    }}
                    className={`p-3 rounded-2xl border transition cursor-pointer flex flex-col justify-between gap-2 ${
                      isActive
                        ? 'bg-purple-500/20 border-purple-400/65 ring-1 ring-purple-400/40'
                        : isSel
                          ? 'bg-amber-400/10 border-amber-400/45'
                          : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            toggleSelectGenre(g.genre);
                          }}
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer ${
                            isSel
                              ? 'bg-amber-400 border-amber-300 text-black'
                              : 'border-white/20 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <div className="min-w-0">
                          <div className="text-sm font-black text-white truncate flex items-center gap-1.5">
                            <Tag className="w-3 h-3 text-purple-300 shrink-0" />
                            {g.genre}
                          </div>
                          <div className="text-[10px] text-zinc-400">
                            {g.artists.length} nghệ sĩ
                            {g.trackCount > 0 ? ` • ${g.trackCount} bài` : ''}
                            {g.totalMs > 0 ? ` • ${formatMinutes(g.totalMs)}` : ''}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${energyColorClass(
                          g.avgEnergy
                        )}`}
                      >
                        ⚡ {g.avgEnergy}
                      </span>
                    </div>

                    {weightRule && weightRule.length > 0 && (
                      <div className="text-[10px] text-emerald-300 font-semibold truncate">
                        {weightRule.map((p) => `${p.pct}% ${p.target}`).join(' + ')}
                      </div>
                    )}

                    <div className="text-[10px] text-zinc-400 truncate">
                      {g.parent ? `Nhánh: ${g.parent} • ` : ''}
                      {g.artists
                        .slice(0, 3)
                        .map((a) => a.name)
                        .join(', ')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Sticky Inspector & Actions Panel */}
        <div className="lg:col-span-5 lg:sticky lg:top-4 space-y-3">
          {/* Inspector Mode Tabs */}
          <div className="p-3 rounded-2xl glass-card border border-white/15 space-y-3">
            <div className="flex flex-wrap items-center gap-1 bg-black/40 p-1 rounded-full text-[11px]">
              {(
                [
                  { id: 'overview', label: 'Chi tiết & Mood', icon: Flame },
                  { id: 'merge', label: 'Merge', icon: Merge },
                  { id: 'fuse', label: 'Fuse', icon: Sparkles },
                  { id: 'weights', label: 'Tỉ lệ %', icon: Percent },
                  { id: 'branch', label: 'Branch', icon: GitBranch },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setInspectorTool(tab.id);
                      if (tab.id === 'weights' && resolvedActiveGenre) {
                        openWeightEditor(resolvedActiveGenre);
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-bold cursor-pointer ${
                      inspectorTool === tab.id
                        ? 'bg-white text-black'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {selectedGenres.size > 0 && (
              <div className="p-2 rounded-xl bg-amber-400/10 border border-amber-400/30 flex items-center justify-between gap-2 text-[11px]">
                <div className="truncate text-amber-200 font-semibold">
                  Đang tick ({selectedGenres.size}): {Array.from(selectedGenres).join(' + ')}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGenres(new Set())}
                  className="text-zinc-400 hover:text-white shrink-0 cursor-pointer"
                >
                  Bỏ tick
                </button>
              </div>
            )}

            {/* 1. Overview & Mood Breakdown + Tree Parent Editor */}
            {inspectorTool === 'overview' && (
              <div className="space-y-3 text-xs">
                {!resolvedActiveGenre ? (
                  <div className="p-6 text-center text-zinc-400 flex flex-col items-center gap-2">
                    <Layers className="w-5 h-5 text-zinc-500" />
                    Bấm vào 1 thể loại bên Cây để xem Mood trung bình &amp; thông số chi tiết.
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-purple-300 font-bold">
                          Nhánh đang xem
                        </div>
                        <h3 className="text-lg font-black text-white flex items-center gap-2 flex-wrap">
                          <span>{resolvedActiveGenre}</span>
                          {isNonMusicalIdentityTag(resolvedActiveGenre) && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 border border-white/15 text-zinc-300">
                              Nhãn danh tính • 0% Race &amp; Mood
                            </span>
                          )}
                        </h3>
                        <div className="text-[11px] text-zinc-400">
                          {activeSummary?.artists.length ?? 0} nghệ sĩ •{' '}
                          {activeSummary?.trackCount ?? 0} bài đã quét •{' '}
                          {activeSummary?.totalMs ? formatMinutes(activeSummary.totalMs) : '0 phút'}
                        </div>
                      </div>
                      {activeSummary && (
                        <button
                          type="button"
                          onClick={() => handleDeleteGenreGlobal(resolvedActiveGenre)}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/25 text-zinc-400 hover:text-rose-200 cursor-pointer"
                          title="Xóa thể loại này khỏi tất cả nghệ sĩ"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Avg Mood Gauge Card */}
                    {(() => {
                      const avgE =
                        activeSummary?.avgEnergy ??
                        getCanonicalDef(resolvedActiveGenre)?.typicalEnergy ??
                        55;
                      return (
                        <div className="p-3 rounded-xl bg-black/35 border border-white/10 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-zinc-300">
                              Mood / Độ Mạnh Trung Bình
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-black border ${energyColorClass(avgE)}`}>
                              {avgE}/100 • {moodTierLabel(avgE)}
                            </span>
                          </div>
                          <div className="h-2.5 rounded-full bg-black/60 overflow-hidden">
                            <div
                              style={{ width: `${avgE}%` }}
                              className={`h-full rounded-full bg-gradient-to-r ${energyBarBg(avgE)}`}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-400">
                            {activeSummary?.hasRealTracks ? (
                              <span>
                                🔥 {activeSummary.peakCount} cao • 🎵 {activeSummary.midCount} vừa • 🌙{' '}
                                {activeSummary.chillCount} trầm
                              </span>
                            ) : (
                              <span>Ước lượng chuẩn hệ thống (chưa có bài hát trực tiếp)</span>
                            )}
                            {activeSummary?.avgBpm && (
                              <span className="text-cyan-300 font-bold">
                                ~{activeSummary.avgBpm} BPM TB
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Tree Parent Selector (supports 1 or 2 fused parents!) */}
                    {(() => {
                      const parents = getGenreParents(resolvedActiveGenre, parentMap);
                      const p1 = parents[0] ?? '';
                      const p2 = parents[1] ?? '';
                      const saveTwoParents = (nextP1: string, nextP2: string) => {
                        const list = Array.from(
                          new Set([nextP1, nextP2].map((x) => x.trim()).filter((x) => x && x !== resolvedActiveGenre))
                        );
                        const nextVal: GenreParentValue =
                          list.length === 0 ? null : list.length === 1 ? list[0] : list;
                        const nextMap = { ...parentMap, [resolvedActiveGenre]: nextVal };
                        setParentMap(nextMap);
                        saveGenreParentMap(nextMap);
                        onRefreshGenres(
                          list.length >= 2
                            ? `Đã ghép "${resolvedActiveGenre}" nằm dưới 2 nhánh "${list.join(' + ')}"`
                            : list.length === 1
                              ? `Đã đặt "${resolvedActiveGenre}" nằm dưới nhánh "${list[0]}"`
                              : `Đã đưa "${resolvedActiveGenre}" lên cấp Gốc (Root)`
                        );
                      };
                      return (
                        <div className="p-3 rounded-xl bg-black/35 border border-white/10 space-y-2">
                          <label className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
                            <GitBranch className="w-3.5 h-3.5" />
                            Vị trí trên Cây (Hỗ trợ ghép 2 nhánh cha):
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <select
                              value={p1}
                              onChange={(e) => saveTwoParents(e.target.value, p2)}
                              className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white"
                            >
                              <option value="">Nhánh 1: Gốc (Root)</option>
                              {allParentChoices
                                .filter((g) => g !== resolvedActiveGenre)
                                .map((g) => (
                                  <option key={g} value={g}>
                                    Cha 1: {g}
                                  </option>
                                ))}
                            </select>
                            <select
                              value={p2}
                              onChange={(e) => saveTwoParents(p1, e.target.value)}
                              className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white"
                            >
                              <option value="">Nhánh 2: Không ghép</option>
                              {allParentChoices
                                .filter((g) => g !== resolvedActiveGenre && g !== p1)
                                .map((g) => (
                                  <option key={g} value={g}>
                                    Ghép: {g}
                                  </option>
                                ))}
                            </select>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Artists inside this genre */}
                    {activeSummary && activeSummary.artists.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          Nghệ sĩ thuộc {resolvedActiveGenre} ({activeSummary.artists.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                          {activeSummary.artists.slice(0, 30).map((a) => (
                            <span
                              key={a.key}
                              className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-[10px] text-zinc-200"
                            >
                              {a.name}
                              {a.msPlayed > 0 ? (
                                <span className="text-zinc-400 ml-1">
                                  ({formatMinutes(a.msPlayed)})
                                </span>
                              ) : null}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* 2. Merge Tool */}
            {inspectorTool === 'merge' && (
              <div className="space-y-2.5 text-xs">
                <div className="font-bold text-amber-300 flex items-center gap-1.5">
                  <Merge className="w-4 h-4" />
                  Gộp trùng (Merge) — vd: rap + hip hop → rap/hip hop
                </div>
                <div className="text-[11px] text-zinc-400">
                  Nguồn:{' '}
                  <span className="text-white font-semibold">
                    {selectedGenres.size > 0
                      ? Array.from(selectedGenres).join(' + ')
                      : resolvedActiveGenre || 'Chọn ở cây bên trái'}
                  </span>
                </div>
                <input
                  type="text"
                  value={mergeTargetName}
                  onChange={(e) => setMergeTargetName(e.target.value)}
                  placeholder="Tên đích (vd: rap/hip hop)..."
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-1.5 text-white focus:outline-none focus:border-amber-400"
                />
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setMergeTargetName(e.target.value);
                  }}
                  className="w-full bg-black/60 border border-white/15 rounded-xl px-3 py-1.5 text-zinc-200"
                >
                  <option value="">Hoặc chọn thể loại hiện có làm đích...</option>
                  {allGenreSummaries.map((g) => (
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
                  disabled={!mergeTargetName.trim()}
                  onClick={handleMerge}
                  className="w-full py-2 rounded-xl bg-amber-400 text-black font-black disabled:opacity-40 cursor-pointer"
                >
                  {mergeKeepOriginals ? 'Nối vào đích' : 'Gộp thành thể loại đích'}
                </button>
              </div>
            )}

            {/* 3. Fuse Tool */}
            {inspectorTool === 'fuse' && (
              <div className="space-y-2.5 text-xs">
                <div className="font-bold text-purple-300 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Hòa trộn (Fuse) — tick 2+ thể loại (vd: pop + indie → indie pop)
                </div>
                <div className="flex items-center gap-1 bg-black/40 p-1 rounded-full w-fit">
                  <button
                    type="button"
                    onClick={() => setFuseLogic('and')}
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                      fuseLogic === 'and' ? 'bg-purple-400 text-black' : 'text-zinc-300'
                    }`}
                  >
                    Có CẢ 2+ (AND)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFuseLogic('or')}
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                      fuseLogic === 'or' ? 'bg-purple-400 text-black' : 'text-zinc-300'
                    }`}
                  >
                    Có 1 TRONG SỐ (OR)
                  </button>
                </div>
                <input
                  type="text"
                  value={fuseNewName}
                  onChange={(e) => setFuseNewName(e.target.value)}
                  placeholder="Tên Fuse (vd: indie pop)..."
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-1.5 text-white focus:outline-none focus:border-purple-400"
                />
                <div className="flex flex-col gap-1.5 text-[11px]">
                  <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fuseReplaceSources}
                      onChange={(e) => setFuseReplaceSources(e.target.checked)}
                    />
                    Thay thế thẻ gốc
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-emerald-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fuseSaveSplit}
                      onChange={(e) => setFuseSaveSplit(e.target.checked)}
                    />
                    Tự động gắn cây &amp; chia đều % cho Race
                  </label>
                </div>
                <button
                  type="button"
                  disabled={selectedGenres.size < 2 || !fuseNewName.trim()}
                  onClick={handleFuse}
                  className="w-full py-2 rounded-xl bg-purple-400 text-black font-black disabled:opacity-40 cursor-pointer"
                >
                  Tạo Fuse ({selectedGenres.size} nguồn)
                </button>
              </div>
            )}

            {/* 4. Percentage Weights Tool */}
            {inspectorTool === 'weights' && (
              <div className="space-y-2.5 text-xs">
                <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <Percent className="w-4 h-4" />
                  Tỉ lệ % thành phần cho "{weightEditingGenre || resolvedActiveGenre}"
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={weightAddTarget}
                    onChange={(e) => setWeightAddTarget(e.target.value)}
                    placeholder="+ thành phần (vd: electronic)..."
                    className="flex-1 bg-black/50 border border-white/15 rounded-xl px-3 py-1.5 text-white focus:outline-none focus:border-emerald-400"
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
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    Thêm
                  </button>
                </div>

                {weightParts.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 space-y-2">
                    {(() => {
                      const totalPct = weightParts.reduce((s, p) => s + p.pct, 0) || 1;
                      return weightParts.map((part, idx) => (
                        <div key={part.target} className="flex items-center gap-2 text-[11px]">
                          <span className="w-24 truncate font-bold text-white">{part.target}</span>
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
                          <span className="w-16 text-right font-mono text-emerald-300 font-bold">
                            {Math.round((part.pct / totalPct) * 100)}%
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

                <button
                  type="button"
                  onClick={handleSaveWeightRule}
                  className="w-full py-2 rounded-xl bg-emerald-400 text-black font-black cursor-pointer"
                >
                  Lưu tỉ lệ % (Đồng bộ Race)
                </button>

                {Object.keys(genreWeights).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {Object.entries(genreWeights).map(([src, parts]) => (
                      <div
                        key={src}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-200"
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
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 5. Branch Tool */}
            {inspectorTool === 'branch' && (
              <div className="space-y-2.5 text-xs">
                <div className="font-bold text-cyan-300 flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4" />
                  Tách nhánh từ [{branchSources.join(', ') || 'Chọn ở cây'}]
                </div>
                <input
                  type="text"
                  value={branchNewName}
                  onChange={(e) => setBranchNewName(e.target.value)}
                  placeholder="Tên nhánh con (vd: city pop, synthpop)..."
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400"
                />
                <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={branchKeepOriginal}
                    onChange={(e) => setBranchKeepOriginal(e.target.checked)}
                  />
                  Giữ lại thể loại cha trên nghệ sĩ
                </label>
                {branchArtistsList.length > 0 && (
                  <div className="p-2 rounded-xl bg-black/35 border border-white/10 max-h-40 overflow-y-auto flex flex-wrap gap-1.5">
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
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border cursor-pointer ${
                            checked
                              ? 'bg-cyan-400 text-black border-cyan-300 font-bold'
                              : 'bg-white/5 text-zinc-300 border-white/10 hover:bg-white/15'
                          }`}
                        >
                          {checked && <Check className="w-2.5 h-2.5" />}
                          {a.name}
                        </button>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  disabled={
                    branchSources.length === 0 ||
                    !branchNewName.trim() ||
                    branchSelectedArtists.size === 0
                  }
                  onClick={handleBranch}
                  className="w-full py-2 rounded-xl bg-cyan-400 text-black font-black disabled:opacity-40 cursor-pointer"
                >
                  Tách nhánh ({branchSelectedArtists.size} nghệ sĩ)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
