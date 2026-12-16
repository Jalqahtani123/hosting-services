/** One RAM total for the host: the Command center "Max RAM pool" and the node's RAM limit are the same number (pure). */
export function poolFromNodes(nodes: { maxRamGb: number }[]): number {
  return nodes.reduce((s, n) => s + Math.max(0, n.maxRamGb), 0);
}

/**
 * With exactly one node the pool and that node are one figure, so saving either updates the other.
 * With several nodes the pool is the sum of the nodes when a node is saved, and stays a global ceiling otherwise.
 */
export function nodeRamAfterPoolSave(nodeCount: number, poolGb: number): number | null {
  return nodeCount === 1 ? poolGb : null;
}
