import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTemporalLineage,
  filterTemporalNodes,
  getDefaultTemporalNodeId,
  resolveSelectedTemporalNode,
} from '../src/lib/temporalGraph';
import type { TemporalDiscoveryNode } from '../src/data/horizon5026';

function makeNode(
  id: string,
  overrides: Partial<TemporalDiscoveryNode> = {}
): TemporalDiscoveryNode {
  return {
    id,
    name: `Node ${id}`,
    eraYear: 2026,
    domain: 'algorithms',
    domainLabel: 'Algorithms',
    maturity: 'Production',
    complexityOrMetric: 'O(log n)',
    summary: `Summary for ${id}`,
    breakthroughMechanism: 'Mechanism',
    applicationImpact: 'Impact',
    prerequisiteIds: [],
    interviewPromptSeed: {
      company: 'Horizon Lab',
      role: 'Principal Systems Architect',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 12,
      focusTopics: `Architecture of ${id}`,
    },
    ...overrides,
  };
}

test('getDefaultTemporalNodeId, filterTemporalNodes, and resolveSelectedTemporalNode handle era defaults and search', () => {
  assert.equal(getDefaultTemporalNodeId('5026'), 'ephemeral-semantic-app-5026');
  assert.equal(getDefaultTemporalNodeId('2026'), 'hnsw-raft-2026');

  const nodes = [
    makeNode('a', { eraYear: 2026, domain: 'algorithms', name: 'Raft Vector Index' }),
    makeNode('b', { eraYear: 5026, domain: 'compute', name: 'Holographic Phase RAM', complexityOrMetric: 'O(1) coherence' }),
  ];

  assert.deepEqual(
    filterTemporalNodes(nodes, 'compute', '').map((n) => n.id),
    ['b']
  );
  assert.deepEqual(
    filterTemporalNodes(nodes, 'all', 'coherence').map((n) => n.id),
    ['b']
  );
  assert.deepEqual(
    filterTemporalNodes(nodes, 'all', '2026').map((n) => n.id),
    ['a']
  );

  assert.equal(resolveSelectedTemporalNode(nodes, [nodes[1]], 'b')?.id, 'b');
  assert.equal(resolveSelectedTemporalNode(nodes, [nodes[1]], 'missing')?.id, 'b');
  assert.equal(resolveSelectedTemporalNode([], [], 'a'), null);
});

test('computeTemporalLineage traces ancestors and descendants and guards against cycles and dangling refs', () => {
  const nodes = [
    makeNode('root', { prerequisiteIds: ['leaf', 'nonexistent'] }), // intentional cycle + dangling id
    makeNode('mid', { prerequisiteIds: ['root'] }),
    makeNode('leaf', { prerequisiteIds: ['mid'] }),
    makeNode('isolated', { prerequisiteIds: [] }),
  ];

  const lineage = computeTemporalLineage(nodes, 'mid');
  assert.deepEqual(
    [...lineage.relatedNodeIds].sort(),
    ['leaf', 'mid', 'root']
  );
  assert.ok(lineage.relatedEdgeKeys.has('root->mid'));
  assert.ok(lineage.relatedEdgeKeys.has('mid->leaf'));
  assert.ok(lineage.relatedEdgeKeys.has('leaf->root'));
  assert.equal(lineage.relatedNodeIds.has('isolated'), false);
  assert.deepEqual(lineage.predecessors.map((n) => n.id), ['root']);
  assert.deepEqual(lineage.descendants.map((n) => n.id), ['leaf']);

  const unknown = computeTemporalLineage(nodes, 'does-not-exist');
  assert.equal(unknown.relatedNodeIds.size, 0);
  assert.equal(unknown.relatedEdgeKeys.size, 0);
  assert.deepEqual(unknown.predecessors, []);
  assert.deepEqual(unknown.descendants, []);
});
