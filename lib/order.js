/*
 * The order CRs are reviewed in.
 */

/**
 * `crs` in stacks, each stack from its bottom CR up (a CR is above the one whose latest head is
 * its latest base), stacks and CRs on the same base by number.
 */
export function reviewOrder(crs) {
  const sorted = [...crs].sort((a, b) => a.id.localeCompare(b.id));
  const byHead = new Map(sorted.map((c) => [c.revisions.at(-1).head, c]));
  const above = new Map();
  const roots = [];
  for (const c of sorted) {
    const below = byHead.get(c.revisions.at(-1).base);
    if (below && below !== c) above.set(below.id, [...(above.get(below.id) ?? []), c]);
    else roots.push(c);
  }
  const order = [];
  const seen = new Set();
  const walk = (c) => {
    if (seen.has(c.id)) return;
    seen.add(c.id);
    order.push(c);
    for (const next of above.get(c.id) ?? []) walk(next);
  };
  roots.forEach(walk);
  sorted.forEach(walk); // CRs in a cycle of heads and bases, which no root reaches
  return order;
}
