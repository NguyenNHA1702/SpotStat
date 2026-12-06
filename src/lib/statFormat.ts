export function formatShortDate(tsMs: number | undefined | null): string {
  if (!tsMs) return '—';
  return new Date(tsMs).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatRelativeDays(tsMs: number | undefined | null): string {
  if (!tsMs) return '—';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(tsMs);
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);

  if (diffDays <= 0) return 'Hôm nay';
  if (diffDays === 1) return 'Hôm qua';
  return `${diffDays} ngày trước`;
}

export function formatMinutes(ms: number | undefined | null): string {
  if (!ms || ms <= 0) return '0 phút';
  const mins = Math.round(ms / 60_000);
  if (mins >= 600) {
    return `${(mins / 60).toFixed(1)} giờ`;
  }
  return `${mins.toLocaleString('vi-VN')} phút`;
}
