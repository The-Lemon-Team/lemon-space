/** Темы сообщений = хештеги. `#C++` → `c++`, `#Воздух` → `воздух`. */
const TAG_RE = /#([\p{L}\p{N}_+#.-]*[\p{L}\p{N}_+#])/gu;

export function normalizeTopic(raw: string): string {
  return raw.trim().replace(/^#+/, '').toLowerCase();
}

export function extractTopics(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(TAG_RE)) {
    const t = normalizeTopic(m[1]);
    if (t) out.add(t);
  }
  return [...out];
}

/** День в заданном часовом поясе (смещение в минутах), формат YYYY-MM-DD. */
export function dayKey(nowMs: number, offsetMin: number): string {
  return new Date(nowMs + offsetMin * 60_000).toISOString().slice(0, 10);
}
