import type {
  TemporalDiscoveryNode,
  TemporalDomainId,
} from '../data/horizon5026';

export interface TemporalLineageResult {
  relatedNodeIds: Set<string>;
  relatedEdgeKeys: Set<string>;
  predecessors: TemporalDiscoveryNode[];
  descendants: TemporalDiscoveryNode[];
}

export function getDefaultTemporalNodeId(activeEraMode: '2026' | '5026'): string {
  return activeEraMode === '5026'
    ? 'ephemeral-semantic-app-5026'
    : 'hnsw-raft-2026';
}

export function filterTemporalNodes(
  nodes: readonly TemporalDiscoveryNode[],
  domainFilter: TemporalDomainId | 'all',
  searchQuery: string
): TemporalDiscoveryNode[] {
  const q = searchQuery.trim().toLowerCase();
  return nodes.filter((node) => {
    const matchesDomain =
      domainFilter === 'all' || node.domain === domainFilter;
    if (!matchesDomain) return false;
    if (!q) return true;
    return (
      node.name.toLowerCase().includes(q) ||
      node.summary.toLowerCase().includes(q) ||
      node.domainLabel.toLowerCase().includes(q) ||
      String(node.eraYear).includes(q) ||
      node.complexityOrMetric.toLowerCase().includes(q)
    );
  });
}

export function resolveSelectedTemporalNode(
  allNodes: readonly TemporalDiscoveryNode[],
  filteredNodes: readonly TemporalDiscoveryNode[],
  selectedId: string
): TemporalDiscoveryNode | null {
  if (allNodes.length === 0) return null;
  const inFiltered = filteredNodes.find((n) => n.id === selectedId);
  if (inFiltered) return inFiltered;
  return (
    allNodes.find((n) => n.id === selectedId) ||
    filteredNodes[0] ||
    allNodes[0]
  );
}

/**
 * Traverses ancestor and descendant lineage with cycle guards so cyclic or
 * malformed prerequisite references can never trigger infinite recursion.
 */
export function computeTemporalLineage(
  nodes: readonly TemporalDiscoveryNode[],
  focusNodeId: string
): TemporalLineageResult {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const childrenById = new Map<string, TemporalDiscoveryNode[]>();

  for (const candidate of nodes) {
    for (const pid of candidate.prerequisiteIds) {
      if (!nodeById.has(pid)) continue;
      const list = childrenById.get(pid);
      if (list) {
        list.push(candidate);
      } else {
        childrenById.set(pid, [candidate]);
      }
    }
  }

  const relatedNodeIds = new Set<string>();
  const relatedEdgeKeys = new Set<string>();

  if (!nodeById.has(focusNodeId)) {
    return {
      relatedNodeIds,
      relatedEdgeKeys,
      predecessors: [],
      descendants: [],
    };
  }

  relatedNodeIds.add(focusNodeId);

  const visitedUp = new Set<string>([focusNodeId]);
  const upQueue: string[] = [focusNodeId];
  while (upQueue.length > 0) {
    const id = upQueue.shift()!;
    const current = nodeById.get(id);
    if (!current) continue;
    for (const pid of current.prerequisiteIds) {
      if (!nodeById.has(pid)) continue;
      relatedEdgeKeys.add(`${pid}->${id}`);
      relatedNodeIds.add(pid);
      if (!visitedUp.has(pid)) {
        visitedUp.add(pid);
        upQueue.push(pid);
      }
    }
  }

  const visitedDown = new Set<string>([focusNodeId]);
  const downQueue: string[] = [focusNodeId];
  while (downQueue.length > 0) {
    const id = downQueue.shift()!;
    const children = childrenById.get(id) || [];
    for (const child of children) {
      relatedEdgeKeys.add(`${id}->${child.id}`);
      relatedNodeIds.add(child.id);
      if (!visitedDown.has(child.id)) {
        visitedDown.add(child.id);
        downQueue.push(child.id);
      }
    }
  }

  const focusNode = nodeById.get(focusNodeId)!;
  const predecessors = focusNode.prerequisiteIds
    .map((id) => nodeById.get(id))
    .filter((n): n is TemporalDiscoveryNode => Boolean(n));
  const descendants = childrenById.get(focusNodeId) || [];

  return {
    relatedNodeIds,
    relatedEdgeKeys,
    predecessors,
    descendants,
  };
}
