import { formatStudyTime, roundedMinutes, type FocusRecord } from './focusModel';

/** Distribute whole units by weight, resolving equal remainders in selection order. */
export function splitByWeight(total: number, weights: readonly number[]) {
  if (!weights.length) return [];

  const units = BigInt(total);
  const sum = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  const divisor = sum || BigInt(weights.length);
  const portions = weights.map((weight, index) => {
    const weighted = units * (sum ? BigInt(weight) : 1n);
    return { index, whole: Number(weighted / divisor), remainder: weighted % divisor };
  });
  const result = portions.map(({ whole }) => whole);
  const remaining = total - result.reduce((sum, portion) => sum + portion, 0);
  portions.sort((a, b) => {
    if (a.remainder === b.remainder) return a.index - b.index;
    return a.remainder > b.remainder ? -1 : 1;
  });
  for (const { index } of portions.slice(0, remaining)) result[index] += 1;
  return result;
}

// Round the total once, then apportion that many whole minutes by largest remainder.
export function minuteShares(portionsMs: readonly number[]) {
  return splitByWeight(roundedMinutes(portionsMs.reduce((sum, ms) => sum + ms, 0)), portionsMs);
}

export function allocationPortions(record: FocusRecord) {
  const allocations = record.allocations ?? [];
  const portions = splitByWeight(
    record.elapsedMs,
    allocations.map(({ percent }) => percent),
  );
  return allocations.map(({ id, title, percent, parentTask }, index) => ({
    ...(parentTask && { parentTask }),
    task: { id, title },
    percent,
    elapsedMs: portions[index],
  }));
}

export function allocationRows(record: FocusRecord) {
  const rows = allocationPortions(record);
  const minutes = minuteShares(rows.map((row) => row.elapsedMs));
  return rows.map((row, index) => ({
    ...row,
    displayMinutes: minutes[index],
    duration: formatStudyTime(row.elapsedMs, minutes[index]),
  }));
}

export function remainingFocusShare(percentages: readonly number[], fixed: ReadonlySet<number>) {
  return percentages.reduce((remaining, percent, index) => {
    return fixed.has(index) ? remaining - percent : remaining;
  }, 100);
}

export function distributeRemainingShares(
  percentages: readonly number[],
  fixed: ReadonlySet<number>,
  weights: readonly number[],
) {
  const adjustable = percentages.map((_, index) => index).filter((index) => !fixed.has(index));
  const shares = splitByWeight(
    remainingFocusShare(percentages, fixed),
    adjustable.map((index) => weights[index]),
  );
  const result = [...percentages];
  adjustable.forEach((index, position) => (result[index] = shares[position]));
  return result;
}

export function averageFocusShares(percentages: readonly number[], fixed: ReadonlySet<number>) {
  return distributeRemainingShares(
    percentages,
    fixed,
    percentages.map(() => 1),
  );
}

export function changeFocusShare(
  percentages: readonly number[],
  index: number,
  value: number,
  fixed: ReadonlySet<number> = new Set(),
  weights = percentages,
) {
  if (fixed.has(index) || fixed.size >= percentages.length - 1) return [...percentages];
  const next = [...percentages];
  next[index] = Math.min(remainingFocusShare(percentages, fixed), Math.max(0, value));
  return distributeRemainingShares(next, new Set([...fixed, index]), weights);
}

// Removing a supplemental row returns its share only to unlocked rows.
export function removeFocusShare(
  rows: NonNullable<FocusRecord['allocations']>,
  id: string,
  fixedIds: readonly string[],
) {
  const remaining = rows.filter((row) => row.id !== id);
  const adjustable = remaining.filter((row) => !fixedIds.includes(row.id));
  const released = rows.find((row) => row.id === id)?.percent ?? 0;
  if (!released) return remaining;
  if (!adjustable.length) return null;
  const portions = splitByWeight(
    released,
    adjustable.map((row) => row.percent),
  );
  let index = 0;
  return remaining.map((row) =>
    fixedIds.includes(row.id) ? row : { ...row, percent: row.percent + portions[index++] },
  );
}
