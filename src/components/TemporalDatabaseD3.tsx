import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { InterviewConfig } from '../types';
import {
  TEMPORAL_DISCOVERY_NODES,
  TEMPORAL_DOMAINS,
  TemporalDiscoveryNode,
  TemporalDomainId,
} from '../data/horizon5026';
import {
  ArrowRight,
  Database,
  GitBranch,
  PlayCircle,
  Search,
  Sparkles,
} from 'lucide-react';

interface TemporalDatabaseD3Props {
  onLaunchTrack: (prefill: Partial<InterviewConfig>) => void;
  activeEraMode?: '2026' | '5026';
}

const EPOCH_YEARS: (2026 | 3026 | 4026 | 5026)[] = [2026, 3026, 4026, 5026];

export function TemporalDatabaseD3({
  onLaunchTrack,
  activeEraMode = '5026',
}: TemporalDatabaseD3Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [containerWidth, setContainerWidth] = useState(860);
  const [domainFilter, setDomainFilter] = useState<TemporalDomainId | 'all'>(
    'all'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(
    activeEraMode === '5026'
      ? 'ephemeral-semantic-app-5026'
      : 'hnsw-raft-2026'
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(Math.max(640, Math.floor(entry.contentRect.width)));
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TEMPORAL_DISCOVERY_NODES.filter((node) => {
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
  }, [domainFilter, searchQuery]);

  const selectedNode = useMemo<TemporalDiscoveryNode>(() => {
    const found = filteredNodes.find((n) => n.id === selectedId);
    if (found) return found;
    return (
      TEMPORAL_DISCOVERY_NODES.find((n) => n.id === selectedId) ||
      filteredNodes[0] ||
      TEMPORAL_DISCOVERY_NODES[0]
    );
  }, [filteredNodes, selectedId]);

  const focusNodeId = hoveredId || selectedNode.id;

  const { relatedNodeIds, relatedEdgeKeys } = useMemo(() => {
    const nodeSet = new Set<string>([focusNodeId]);
    const edgeSet = new Set<string>();
    const nodeById = new Map(TEMPORAL_DISCOVERY_NODES.map((n) => [n.id, n]));

    // Walk ancestors
    const walkUp = (id: string) => {
      const current = nodeById.get(id);
      if (!current) return;
      for (const pid of current.prerequisiteIds) {
        edgeSet.add(`${pid}->${id}`);
        if (!nodeSet.has(pid)) {
          nodeSet.add(pid);
          walkUp(pid);
        }
      }
    };

    // Walk descendants
    const walkDown = (id: string) => {
      for (const candidate of TEMPORAL_DISCOVERY_NODES) {
        if (candidate.prerequisiteIds.includes(id)) {
          edgeSet.add(`${id}->${candidate.id}`);
          if (!nodeSet.has(candidate.id)) {
            nodeSet.add(candidate.id);
            walkDown(candidate.id);
          }
        }
      }
    };

    walkUp(focusNodeId);
    walkDown(focusNodeId);

    return { relatedNodeIds: nodeSet, relatedEdgeKeys: edgeSet };
  }, [focusNodeId]);

  const predecessors = useMemo(
    () =>
      selectedNode.prerequisiteIds
        .map((id) => TEMPORAL_DISCOVERY_NODES.find((n) => n.id === id))
        .filter((n): n is TemporalDiscoveryNode => Boolean(n)),
    [selectedNode]
  );

  const descendants = useMemo(
    () =>
      TEMPORAL_DISCOVERY_NODES.filter((n) =>
        n.prerequisiteIds.includes(selectedNode.id)
      ),
    [selectedNode]
  );

  // D3 SVG Evolutionary Timeline Rendering
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svgWidth = Math.max(700, containerWidth);
    const svgHeight = 420;
    const margin = { top: 44, right: 86, bottom: 36, left: 138 };

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${svgWidth} ${svgHeight}`);

    const xScale = d3
      .scaleLinear()
      .domain([2026, 5026])
      .range([margin.left, svgWidth - margin.right]);

    const yScale = d3
      .scalePoint<TemporalDomainId>()
      .domain(TEMPORAL_DOMAINS.map((d) => d.id))
      .range([margin.top + 18, svgHeight - margin.bottom - 12])
      .padding(0.25);

    const nodePositions = new Map<
      string,
      { x: number; y: number; node: TemporalDiscoveryNode }
    >();

    for (const node of TEMPORAL_DISCOVERY_NODES) {
      nodePositions.set(node.id, {
        x: xScale(node.eraYear),
        y: yScale(node.domain) ?? margin.top,
        node,
      });
    }

    const visibleIdSet = new Set(filteredNodes.map((n) => n.id));

    // Epoch vertical guides & labels
    const epochGroup = svg.append('g').attr('class', 'epoch-guides');
    for (const yr of EPOCH_YEARS) {
      const gx = xScale(yr);
      epochGroup
        .append('line')
        .attr('x1', gx)
        .attr('x2', gx)
        .attr('y1', margin.top - 10)
        .attr('y2', svgHeight - margin.bottom + 8)
        .attr('stroke', 'currentColor')
        .attr('stroke-opacity', yr === Number(activeEraMode) ? 0.35 : 0.12)
        .attr('stroke-dasharray', yr === Number(activeEraMode) ? '0' : '4 4');

      epochGroup
        .append('text')
        .attr('x', gx)
        .attr('y', 24)
        .attr('text-anchor', 'middle')
        .attr('fill', 'currentColor')
        .attr('opacity', yr === Number(activeEraMode) ? 1 : 0.72)
        .style('font-family', 'JetBrains Mono, monospace')
        .style('font-size', '12px')
        .style('font-weight', yr === Number(activeEraMode) ? '700' : '500')
        .text(`Year ${yr}`);
    }

    // Domain swimlanes & labels
    const laneGroup = svg.append('g').attr('class', 'domain-lanes');
    for (const dom of TEMPORAL_DOMAINS) {
      const ly = yScale(dom.id) ?? 0;
      const laneDimmed = domainFilter !== 'all' && domainFilter !== dom.id;

      laneGroup
        .append('line')
        .attr('x1', margin.left - 12)
        .attr('x2', svgWidth - margin.right + 12)
        .attr('y1', ly)
        .attr('y2', ly)
        .attr('stroke', 'currentColor')
        .attr('stroke-opacity', laneDimmed ? 0.05 : 0.12);

      laneGroup
        .append('text')
        .attr('x', margin.left - 20)
        .attr('y', ly + 4)
        .attr('text-anchor', 'end')
        .attr('fill', 'currentColor')
        .attr('opacity', laneDimmed ? 0.35 : 0.85)
        .style('font-family', 'Plus Jakarta Sans, sans-serif')
        .style('font-size', '12px')
        .style('font-weight', '600')
        .text(dom.shortLabel);
    }

    // Curved lineage edges via D3 path generator
    const edgesGroup = svg.append('g').attr('class', 'lineage-edges');
    const linkGenerator = d3
      .linkHorizontal<
        { source: [number, number]; target: [number, number] },
        [number, number]
      >()
      .x((d) => d[0])
      .y((d) => d[1]);

    for (const node of TEMPORAL_DISCOVERY_NODES) {
      const targetPos = nodePositions.get(node.id);
      if (!targetPos) continue;

      for (const pid of node.prerequisiteIds) {
        const sourcePos = nodePositions.get(pid);
        if (!sourcePos) continue;

        const key = `${pid}->${node.id}`;
        const isHighlighted = relatedEdgeKeys.has(key);
        const bothVisible = visibleIdSet.has(pid) && visibleIdSet.has(node.id);

        const pathD = linkGenerator({
          source: [sourcePos.x, sourcePos.y],
          target: [targetPos.x, targetPos.y],
        });

        edgesGroup
          .append('path')
          .attr('d', pathD || '')
          .attr('fill', 'none')
          .attr('stroke', isHighlighted ? '#8b5cf6' : 'currentColor')
          .attr(
            'stroke-opacity',
            !bothVisible ? 0.06 : isHighlighted ? 0.92 : 0.2
          )
          .attr('stroke-width', isHighlighted ? 2.4 : 1.3);
      }
    }

    // Discovery Nodes
    const nodesGroup = svg.append('g').attr('class', 'discovery-nodes');
    for (const node of TEMPORAL_DISCOVERY_NODES) {
      const pos = nodePositions.get(node.id);
      if (!pos) continue;

      const isVisible = visibleIdSet.has(node.id);
      const isSelected = node.id === selectedNode.id;
      const isRelated = relatedNodeIds.has(node.id);

      const g = nodesGroup
        .append('g')
        .attr('transform', `translate(${pos.x}, ${pos.y})`)
        .attr('tabindex', isVisible ? 0 : -1)
        .attr('role', 'button')
        .attr(
          'aria-label',
          `${node.name}, Year ${node.eraYear}, ${node.domainLabel}`
        )
        .style('cursor', isVisible ? 'pointer' : 'default')
        .style('opacity', isVisible ? (isRelated ? 1 : 0.55) : 0.16)
        .on('click', () => {
          if (isVisible) setSelectedId(node.id);
        })
        .on('mouseenter', () => {
          if (isVisible) setHoveredId(node.id);
        })
        .on('mouseleave', () => {
          setHoveredId(null);
        })
        .on('keydown', (event: KeyboardEvent) => {
          if (isVisible && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            setSelectedId(node.id);
          }
        });

      if (isSelected) {
        g.append('circle')
          .attr('r', 15)
          .attr('fill', '#8b5cf6')
          .attr('fill-opacity', 0.18)
          .attr('stroke', '#a78bfa')
          .attr('stroke-width', 1.5);
      }

      const fillTone =
        node.maturity === 'Production'
          ? '#10b981'
          : node.maturity === 'Emerging'
            ? '#7c3aed'
            : node.maturity === 'Discovered'
              ? '#a855f7'
              : '#c026d3';

      g.append('circle')
        .attr('r', isSelected ? 8.5 : isRelated ? 7 : 5.5)
        .attr('fill', fillTone)
        .attr('stroke', isSelected ? '#ffffff' : '#090512')
        .attr('stroke-width', isSelected ? 2.2 : 1.2);

      // Compact title label tucked neatly above/beside node
      const labelAnchor = node.eraYear === 5026 ? 'end' : 'start';
      const labelDx = node.eraYear === 5026 ? -13 : 12;
      const truncatedName =
        node.name.length > 26 ? `${node.name.slice(0, 24)}…` : node.name;

      g.append('text')
        .attr('x', labelDx)
        .attr('y', -9)
        .attr('text-anchor', labelAnchor)
        .attr('fill', 'currentColor')
        .attr('opacity', isSelected || isRelated ? 0.96 : 0.72)
        .style('font-family', 'Plus Jakarta Sans, sans-serif')
        .style('font-size', isSelected ? '11.5px' : '10.5px')
        .style('font-weight', isSelected ? '700' : '500')
        .text(truncatedName);
    }
  }, [
    activeEraMode,
    containerWidth,
    domainFilter,
    filteredNodes,
    relatedEdgeKeys,
    relatedNodeIds,
    selectedNode.id,
  ]);

  const discoveredCount = filteredNodes.filter(
    (n) => n.maturity === 'Discovered' || n.maturity === 'Theoretical'
  ).length;

  return (
    <div className="space-y-6">
      {/* Filter & Search Bar */}
      <div className="amoled-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#140f1f] dark:text-white flex items-center gap-2">
              <Database
                size={18}
                className="text-violet-700 dark:text-violet-400"
              />
              <span>Simulated Temporal Database · 2026 to 5026 Lineage</span>
            </h2>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] tabular-nums">
              {filteredNodes.length} indexed nodes · {discoveredCount}{' '}
              discovered &amp; frontier breakthroughs · Click any node to trace
              ancestors
            </p>
          </div>

          <div className="relative w-full lg:w-80">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5a5170] dark:text-[#a69cbe]"
            />
            <input
              type="text"
              aria-label="Filter temporal database discoveries"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search method, year, complexity..."
              className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl py-2.5 pl-9 pr-3.5 text-xs text-[#140f1f] dark:text-white placeholder:text-[#5a5170] dark:placeholder:text-[#a69cbe] focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={domainFilter === 'all'}
            onClick={() => setDomainFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              domainFilter === 'all'
                ? 'amoled-btn-primary border-transparent text-white'
                : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea]'
            }`}
          >
            All Domains
          </button>
          {TEMPORAL_DOMAINS.map((dom) => (
            <button
              key={dom.id}
              type="button"
              aria-pressed={domainFilter === dom.id}
              onClick={() => setDomainFilter(dom.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                domainFilter === dom.id
                  ? 'amoled-btn-primary border-transparent text-white'
                  : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea]'
              }`}
            >
              {dom.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive D3 Canvas + Discovery Explorer Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* D3 Visualization Stage (8 cols) */}
        <div
          ref={containerRef}
          className="xl:col-span-8 amoled-surface rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5a5170] dark:text-[#a69cbe]">
            <span>Evolutionary DAG · Scroll horizontally on narrow viewports</span>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span className="text-emerald-700 dark:text-emerald-400">
                Production
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-violet-700 dark:text-violet-400">
                Emerging
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-purple-700 dark:text-purple-300">
                Discovered
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-fuchsia-700 dark:text-fuchsia-300">
                Theoretical
              </span>
            </div>
          </div>

          <div className="w-full overflow-x-auto rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-2">
            <svg
              ref={svgRef}
              role="img"
              aria-label="D3 evolutionary timeline of discovered algorithms and computing substrates from 2026 to 5026"
              className="w-full min-w-[700px] h-[420px] text-[#140f1f] dark:text-[#f5f3ff] select-none"
            />
          </div>

          {filteredNodes.length === 0 && (
            <div className="p-4 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] text-center text-xs text-[#5a5170] dark:text-[#a69cbe]">
              No discoveries match “{searchQuery}”. Clear the search filter to
              inspect the full 3,000-year timeline.
            </div>
          )}
        </div>

        {/* Discovery Explorer Panel (4 cols) */}
        <div className="xl:col-span-4 amoled-surface rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="space-y-1.5 border-b border-[#e4ddf5] dark:border-[#26193f] pb-4">
            <div className="text-xs font-mono tabular-nums text-violet-700 dark:text-violet-400">
              Year {selectedNode.eraYear} · {selectedNode.domainLabel} ·{' '}
              {selectedNode.maturity}
            </div>
            <h3 className="text-lg font-bold text-[#140f1f] dark:text-white leading-snug">
              {selectedNode.name}
            </h3>
            <div className="text-xs font-mono font-semibold text-purple-700 dark:text-purple-300 tabular-nums">
              {selectedNode.complexityOrMetric}
            </div>
          </div>

          <div className="space-y-3 text-xs leading-relaxed text-[#362f47] dark:text-[#d8d0ea]">
            <p>{selectedNode.summary}</p>
            <div className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] space-y-1">
              <div className="font-bold text-[#140f1f] dark:text-white">
                Discovered Mechanism
              </div>
              <p className="text-[#5a5170] dark:text-[#a69cbe]">
                {selectedNode.breakthroughMechanism}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-violet-600/10 border border-violet-500/35 space-y-1">
              <div className="font-bold text-violet-800 dark:text-violet-300">
                Application &amp; Web Evolution Impact
              </div>
              <p className="text-[#140f1f] dark:text-[#f5f3ff]">
                {selectedNode.applicationImpact}
              </p>
            </div>
          </div>

          {/* Ancestor & Descendant Lineage Links */}
          {(predecessors.length > 0 || descendants.length > 0) && (
            <div className="space-y-2.5 pt-2 border-t border-[#e4ddf5] dark:border-[#26193f]">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#5a5170] dark:text-[#a69cbe]">
                <GitBranch size={13} />
                <span>Temporal Lineage Links</span>
              </div>

              {predecessors.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
                    Evolved from:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {predecessors.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedId(p.id)}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-[11px] font-medium text-[#140f1f] dark:text-white cursor-pointer"
                      >
                        {p.eraYear} · {p.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {descendants.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
                    Unlocks next:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {descendants.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setSelectedId(d.id)}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-[11px] font-medium text-violet-700 dark:text-violet-300 cursor-pointer"
                      >
                        {d.eraYear} · {d.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => onLaunchTrack(selectedNode.interviewPromptSeed)}
            className="w-full py-2.5 px-4 rounded-xl amoled-btn-primary text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <PlayCircle size={15} />
            <span>Launch {selectedNode.eraYear} Era Interview</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>

      {/* Accessible Discovery Ledger Strip */}
      <div className="amoled-surface rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#140f1f] dark:text-white flex items-center gap-2">
            <Sparkles
              size={15}
              className="text-violet-700 dark:text-violet-400"
            />
            <span>Indexed Discoveries Ledger</span>
          </h3>
          <span className="text-xs font-mono tabular-nums text-[#5a5170] dark:text-[#a69cbe]">
            {filteredNodes.length} entries
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredNodes.map((node) => {
            const active = node.id === selectedNode.id;
            return (
              <button
                key={node.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedId(node.id)}
                className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-violet-600/12 border-violet-500'
                    : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/60'
                }`}
              >
                <div className="text-[11px] font-mono tabular-nums text-violet-700 dark:text-violet-400">
                  {node.eraYear} · {node.domainLabel} · {node.maturity}
                </div>
                <div className="text-xs font-bold text-[#140f1f] dark:text-white mt-1 truncate">
                  {node.name}
                </div>
                <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] mt-0.5 truncate">
                  {node.complexityOrMetric}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
