export function filter(log, query = "") {
  if (!query.trim()) return log.slice();

  const needle = query.toLowerCase();
  return log.filter(entry => entry.msg.toLowerCase().includes(needle));
}
