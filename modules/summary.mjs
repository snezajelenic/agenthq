export function summary(log) {
  const counts = Array(8).fill(0);
  for (const { i } of log) if (i >= 0 && i < 8) counts[i]++;
  return counts;
}
