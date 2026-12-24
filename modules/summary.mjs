export function summary(log) {
  const counts = Array(8).fill(0);
  for (const { i } of log) counts[i]++;
  return counts;
}
