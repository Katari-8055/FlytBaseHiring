/** Do these items hold every token exactly once? Returns the ones that do not. */
export function notExactlyOnce(items: { text: string }[], tokens: string[]): string[] {
  return tokens.flatMap((token) => {
    const n = items.filter((i) => i.text.includes(token)).length;
    return n === 1 ? [] : [`${token}: ${n} times`];
  });
}

export function repeatedIds(items: { id: string }[]): string[] {
  const seen = new Set<string>();
  return items.flatMap(({ id }) => (seen.has(id) ? [id] : (seen.add(id), [])));
}

/** Places where a list that should only go up goes down or stays. */
export function outOfOrder(values: number[]): string[] {
  return values.flatMap((v, i) => (i > 0 && v <= values[i - 1] ? [`${values[i - 1]} then ${v}`] : []));
}

export function inOrderOf(shown: string[], expected: string[]): boolean {
  const positions = expected.map((token) => shown.findIndex((t) => t.includes(token)));
  return positions.every((p, i) => p >= 0 && (i === 0 || p > positions[i - 1]));
}
