import { formatFocusPercent } from './focusModel';
import type { FocusTaskStat } from './focusTaskStats';

export function formatTileShare(percent: number) {
  return percent < 1 ? formatFocusPercent(percent) : Math.round(percent) + '%';
}

export const tileColors = [
  '#ffe6bc',
  '#cef0eb',
  '#e5f0fa',
  '#ffe5df',
  '#eee7fb',
  '#e2f1d8',
  '#ffefc7',
  '#dce9ff',
];

// The source is sorted by time. Within each band, width represents the share
// of the band's duration. Height represents its share of the chart.
export function layoutFocusTiles<T extends FocusTaskStat>(rows: T[], width: number) {
  const total = rows.reduce((sum, row) => sum + row.elapsedMs, 0);
  const columns = width >= 860 ? 4 : width >= 520 ? 3 : 2;
  const candidates = rows.slice(0, columns * 3).filter((row) => row.elapsedMs >= total * 0.025);
  if (width < 490) {
    const bands = candidates.map((item) => ({ items: [item], ms: item.elapsedMs }));
    return {
      bands,
      chartMs: bands.reduce((sum, band) => sum + band.ms, 0),
      compact: rows.slice(candidates.length),
    };
  }
  const bands: { items: T[]; ms: number }[] = [];
  let placed = 0;
  while (placed < candidates.length && bands.length < 3) {
    const count = candidates.length - placed;
    // Prefer two pairs for four entries, and a full-width lead tile for three.
    const remainingBands = 3 - bands.length;
    const slots =
      count <= 2 || remainingBands === 1
        ? Math.min(count, columns)
        : count <= 4
          ? count - 2
          : Math.min(columns, Math.ceil(count / remainingBands));
    const items = candidates.slice(placed, placed + slots);
    let ms = items.reduce((sum, row) => sum + row.elapsedMs, 0);
    // Wrap instead of squeezing a narrow tile until its label is unreadable.
    while (items.length > 1 && items[items.length - 1].elapsedMs * width < ms * 96) {
      ms -= items.pop()!.elapsedMs;
    }
    if (bands.length && ms < total * 0.1) break;
    bands.push({ items, ms });
    placed += items.length;
  }
  const chartMs = bands.reduce((sum, band) => sum + band.ms, 0);
  return { bands, chartMs, compact: rows.slice(placed) };
}
