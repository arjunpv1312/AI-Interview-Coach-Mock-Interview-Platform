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
  computeTemporalLineage,
  filterTemporalNodes,
  getDefaultTemporalNodeId,
  resolveSelectedTemporalNode,
} from '../lib/temporalGraph';
import {
  getNextMenuFocusIndex,
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import {
  ArrowRight,
  Database,
  GitBranch,
  PlayCircle,
  Search,
  Sparkles,
  X,
} from 'lucide-react';

interface TemporalDatabaseD3Props {
  onLaunchTrack: (prefill: Partial<InterviewConfig>) => void;
  activeEraMode?: '2026' | '5026';
}

const EPOCH_YEARS: (2026 | 3026 | 4026 | 5026)[] = [2026, 3026, 4026, 5026];

function focusTemporalNodeById(svgEl: SVGSVGElement, nodeId: string): void {
  const nodes = svgEl.querySelectorAll<SVGGElement>('g.discovery-node');
  for (const el of nodes) {
    if (el.getAttribute('data-node-id') === nodeId) {
      el.focus({ preventScroll: true });
      return;
    }
  }
}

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
  const [selectedId, setSelectedId] = useState<string>(() =>
    getDefaultTemporalNodeId(activeEraMode)
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const prevEraModeRef = useRef(activeEraMode);
  const pendingFocusNodeIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevEraModeRef.current !== activeEraMode) {
      prevEraModeRef.current = activeEraMode;
      setHoveredId(null);
      setSelectedId(getDefaultTemporalNodeId(activeEraMode));
    }
  }, [activeEraMode]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = (width: number) => {
      if (width > 0) {
        const nextWidth = Math.max(640, Math.floor(width));
        setContainerWidth((prev) => (prev === nextWidth ? prev : nextWidth));
      }
    };

    measure(el.clientWidth);

    if (typeof ResizeObserver === 'undefined') return;
    let frameId: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const latest = entries[entries.length - 1];
      const width = latest?.contentRect.width ?? 0;
      if (width <= 0) return;
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        frameId = null;
        measure(width);
      });
    });
    observer.observe(el);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, []);

  const filteredNodes = useMemo(
    () =>
      filterTemporalNodes(
        TEMPORAL_DISCOVERY_NODES,
        domainFilter,
        searchQuery
      ),
    [domainFilter, searchQuery]
  );

  const selectedNode = useMemo<TemporalDiscoveryNode>(
    () =>
      resolveSelectedTemporalNode(
        TEMPORAL_DISCOVERY_NODES,
        filteredNodes,
        selectedId
      ) || TEMPORAL_DISCOVERY_NODES[0],
    [filteredNodes, selectedId]
  );

  const visibleIdSet = useMemo(
    () => new Set(filteredNodes.map((n) => n.id)),
    [filteredNodes]
  );
  const visibleIdSetRef = useRef(visibleIdSet);
  visibleIdSetRef.current = visibleIdSet;

  const domainOrder = useMemo(() => {
    const map = new Map<TemporalDomainId, number>();
    TEMPORAL_DOMAINS.forEach((d, idx) => map.set(d.id, idx));
    return map;
  }, []);

  const orderedVisibleIds = useMemo(() => {
    return [...filteredNodes]
      .sort((a, b) => {
        if (a.eraYear !== b.eraYear) return a.eraYear - b.eraYear;
        return (domainOrder.get(a.domain) ?? 0) - (domainOrder.get(b.domain) ?? 0);
      })
      .map((n) => n.id);
  }, [domainOrder, filteredNodes]);
  const orderedVisibleIdsRef = useRef(orderedVisibleIds);
  orderedVisibleIdsRef.current = orderedVisibleIds;

  useEffect(() => {
    if (hoveredId && !visibleIdSet.has(hoveredId)) {
      setHoveredId(null);
    }
  }, [hoveredId, visibleIdSet]);

  const activeHoveredId = hoveredId && visibleIdSet.has(hoveredId) ? hoveredId : null;
  const focusNodeId = activeHoveredId || selectedNode.id;

  const { relatedNodeIds, relatedEdgeKeys } = useMemo(
    () => computeTemporalLineage(TEMPORAL_DISCOVERY_NODES, focusNodeId),
    [focusNodeId]
  );

  const { predecessors, descendants } = useMemo(
    () => computeTemporalLineage(TEMPORAL_DISCOVERY_NODES, selectedNode.id),
    [selectedNode.id]
  );

  // Effect 1: Build D3 SVG geometry once per layout/era/domain change so hover & selection
  // never destroy the DOM or drop keyboard focus.
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svgWidth = Math.max(700, containerWidth);
    const svgHeight = 420;
    const margin = { top: 44, right: 86, bottom: 36, left: 138 };

    const svg = d3.select(svgEl);
    svg.selectAll('*').on('.', null).remove();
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

      const prereqs = Array.isArray(node.prerequisiteIds)
        ? node.prerequisiteIds
        : [];
      for (const pid of prereqs) {
        const sourcePos = nodePositions.get(pid);
        if (!sourcePos) continue;

        const key = `${pid}->${node.id}`;
        const pathD = linkGenerator({
          source: [sourcePos.x, sourcePos.y],
          target: [targetPos.x, targetPos.y],
        });

        edgesGroup
          .append('path')
          .attr('class', 'lineage-edge')
          .attr('data-source-id', pid)
          .attr('data-target-id', node.id)
          .attr('data-edge-key', key)
          .attr('d', pathD || '')
          .attr('fill', 'none')
          .attr('stroke', 'currentColor')
          .attr('stroke-opacity', 0.2)
          .attr('stroke-width', 1.3);
      }
    }

    // Discovery Nodes
    const nodesGroup = svg.append('g').attr('class', 'discovery-nodes');
    for (const node of TEMPORAL_DISCOVERY_NODES) {
      const pos = nodePositions.get(node.id);
      if (!pos) continue;

      const g = nodesGroup
        .append('g')
        .attr('class', 'discovery-node')
        .attr('data-node-id', node.id)
        .attr('transform', `translate(${pos.x}, ${pos.y})`)
        .attr('role', 'button')
        .attr(
          'aria-label',
          `${node.name}, Year ${node.eraYear}, ${node.domainLabel}`
        )
        .on('click', () => {
          if (visibleIdSetRef.current.has(node.id)) setSelectedId(node.id);
        })
        .on('mouseenter', () => {
          if (visibleIdSetRef.current.has(node.id)) setHoveredId(node.id);
        })
        .on('mouseleave', () => {
          setHoveredId(null);
        })
        .on('focus', () => {
          if (visibleIdSetRef.current.has(node.id)) setHoveredId(node.id);
        })
        .on('blur', () => {
          setHoveredId((curr) => (curr === node.id ? null : curr));
        })
        .on('keydown', (event: KeyboardEvent) => {
          if (
            !visibleIdSetRef.current.has(node.id) ||
            isComposingShortcutEvent(event) ||
            hasSystemModifierKey(event)
          ) {
            return;
          }

          if (event.key === 'Enter' || event.key === ' ') {
            if (event.repeat) return;
            event.preventDefault();
            setSelectedId(node.id);
            return;
          }

          if (event.key === 'Escape') {
            setHoveredId((curr) => (curr === node.id ? null : curr));
            return;
          }

          const mappedKey =
            event.key === 'ArrowRight'
              ? 'ArrowDown'
              : event.key === 'ArrowLeft'
                ? 'ArrowUp'
                : event.key === 'ArrowDown' ||
                    event.key === 'ArrowUp' ||
                    event.key === 'Home' ||
                    event.key === 'End'
                  ? event.key
                  : null;
          if (!mappedKey) return;

          const ids = orderedVisibleIdsRef.current;
          const currentIndex = ids.indexOf(node.id);
          const nextIndex = getNextMenuFocusIndex(
            currentIndex,
            mappedKey,
            ids.length
          );
          if (nextIndex === null) return;

          const nextId = ids[nextIndex];
          if (!nextId) return;
          event.preventDefault();
          focusTemporalNodeById(svgEl, nextId);
        });

      g.append('title').text(
        `${node.name} (Year ${node.eraYear} · ${node.domainLabel} · ${node.maturity})`
      );

      g.append('circle')
        .attr('class', 'node-halo')
        .attr('r', 15)
        .attr('fill', '#8b5cf6')
        .attr('fill-opacity', 0)
        .attr('stroke', '#a78bfa')
        .attr('stroke-width', 1.5)
        .attr('stroke-opacity', 0);

      const fillTone =
        node.maturity === 'Production'
          ? '#10b981'
          : node.maturity === 'Emerging'
            ? '#7c3aed'
            : node.maturity === 'Discovered'
              ? '#a855f7'
              : '#c026d3';

      g.append('circle')
        .attr('class', 'node-core')
        .attr('r', 5.5)
        .attr('fill', fillTone)
        .attr('stroke', '#090512')
        .attr('stroke-width', 1.2);

      const labelAnchor = node.eraYear === 5026 ? 'end' : 'start';
      const labelDx = node.eraYear === 5026 ? -13 : 12;
      const truncatedName =
        node.name.length > 26 ? `${node.name.slice(0, 24)}…` : node.name;

      g.append('text')
        .attr('class', 'node-label')
        .attr('x', labelDx)
        .attr('y', -9)
        .attr('text-anchor', labelAnchor)
        .attr('fill', 'currentColor')
        .attr('opacity', 0.72)
        .style('font-family', 'Plus Jakarta Sans, sans-serif')
        .style('font-size', '10.5px')
        .style('font-weight', '500')
        .text(truncatedName);
    }

    return () => {
      const activeEl = document.activeElement;
      if (activeEl instanceof Element && svgEl.contains(activeEl)) {
        const activeNodeId = activeEl.getAttribute('data-node-id');
        if (activeNodeId) {
          pendingFocusNodeIdRef.current = activeNodeId;
        }
      }
      svg.selectAll('*').on('.', null).remove();
    };
  }, [activeEraMode, containerWidth, domainFilter]);

  // Effect 2: Update visibility, hover lineage, and selection styling in place.
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);

    svg.selectAll<SVGPathElement, unknown>('path.lineage-edge').each(function () {
      const el = d3.select(this);
      const key = el.attr('data-edge-key') || '';
      const sourceId = el.attr('data-source-id') || '';
      const targetId = el.attr('data-target-id') || '';
      const isHighlighted = relatedEdgeKeys.has(key);
      const bothVisible = visibleIdSet.has(sourceId) && visibleIdSet.has(targetId);

      el.attr('stroke', isHighlighted ? '#8b5cf6' : 'currentColor')
        .attr(
          'stroke-opacity',
          !bothVisible ? 0.06 : isHighlighted ? 0.92 : 0.2
        )
        .attr('stroke-width', isHighlighted ? 2.4 : 1.3);
    });

    const tabStopId =
      activeHoveredId ||
      (visibleIdSet.has(selectedNode.id)
        ? selectedNode.id
        : orderedVisibleIds[0] || null);

    svg.selectAll<SVGGElement, unknown>('g.discovery-node').each(function () {
      const g = d3.select(this);
      const nodeId = g.attr('data-node-id') || '';
      const isVisible = visibleIdSet.has(nodeId);
      const isSelected = nodeId === selectedNode.id;
      const isRelated = relatedNodeIds.has(nodeId);

      g.attr('tabindex', isVisible && nodeId === tabStopId ? 0 : -1)
        .attr('aria-pressed', isVisible ? String(isSelected) : null)
        .attr('aria-hidden', isVisible ? null : 'true')
        .attr('aria-disabled', isVisible ? null : 'true')
        .style('pointer-events', isVisible ? 'auto' : 'none')
        .style('cursor', isVisible ? 'pointer' : 'default')
        .style('opacity', isVisible ? (isRelated ? 1 : 0.55) : 0.16);

      g.select<SVGCircleElement>('circle.node-halo')
        .attr('fill-opacity', isSelected ? 0.18 : 0)
        .attr('stroke-opacity', isSelected ? 1 : 0);

      g.select<SVGCircleElement>('circle.node-core')
        .attr('r', isSelected ? 8.5 : isRelated ? 7 : 5.5)
        .attr('stroke', isSelected ? '#ffffff' : '#090512')
        .attr('stroke-width', isSelected ? 2.2 : 1.2);

      g.select<SVGTextElement>('text.node-label')
        .attr('opacity', isSelected || isRelated ? 0.96 : 0.72)
        .style('font-size', isSelected ? '11.5px' : '10.5px')
        .style('font-weight', isSelected ? '700' : '500');
    });

    const pendingFocusId = pendingFocusNodeIdRef.current;
    if (pendingFocusId) {
      pendingFocusNodeIdRef.current = null;
      if (visibleIdSet.has(pendingFocusId)) {
        focusTemporalNodeById(svgEl, pendingFocusId);
      }
    }
  }, [
    activeEraMode,
    activeHoveredId,
    containerWidth,
    domainFilter,
    orderedVisibleIds,
    relatedEdgeKeys,
    relatedNodeIds,
    selectedNode.id,
    visibleIdSet,
  ]);

  const discoveredCount = filteredNodes.filter(
    (n) => n.maturity === 'Discovered' || n.maturity === 'Theoretical'
  ).length;

  const handleSelectLineageNode = (nodeId: string, nodeName: string) => {
    if (!visibleIdSet.has(nodeId)) {
      setDomainFilter('all');
      setSearchQuery('');
      setStatusMessage(`Cleared filters to show ${nodeName}.`);
    } else {
      setStatusMessage(`Selected ${nodeName}.`);
    }
    setSelectedId(nodeId);
  };

  return (
    <div className="space-y-6">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </div>

      {/* Filter & Search Bar */}
      <div className="amoled-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#140f1f] dark:text-white flex items-center gap-2">
              <Database
                size={18}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400"
              />
              <span>Simulated Temporal Database · 2026 to 5026 Lineage</span>
            </h2>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] tabular-nums">
              {filteredNodes.length} indexed{' '}
              {filteredNodes.length === 1 ? 'node' : 'nodes'} ·{' '}
              {discoveredCount} discovered &amp; frontier{' '}
              {discoveredCount === 1 ? 'breakthrough' : 'breakthroughs'} · Click
              any node to trace ancestors
            </p>
          </div>

          <div className="relative w-full lg:w-80">
            <Search
              size={15}
              aria-hidden="true"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5a5170] dark:text-[#a69cbe]"
            />
            <input
              type="text"
              maxLength={80}
              aria-label="Filter temporal database discoveries"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Escape' &&
                  searchQuery &&
                  !isComposingShortcutEvent(e.nativeEvent)
                ) {
                  e.stopPropagation();
                  setSearchQuery('');
                  setStatusMessage('Search filter cleared.');
                }
              }}
              placeholder="Search method, year, complexity..."
              className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl py-2.5 pl-9 pr-9 text-xs text-[#140f1f] dark:text-white placeholder:text-[#5a5170] dark:placeholder:text-[#a69cbe] focus:outline-none focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => {
                  setSearchQuery('');
                  setStatusMessage('Search filter cleared.');
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div
          role="group"
          aria-label="Filter discoveries by domain"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            aria-pressed={domainFilter === 'all'}
            onClick={() => setDomainFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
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
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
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

          <div
            tabIndex={0}
            role="region"
            aria-label="Scrollable temporal lineage diagram"
            className="w-full overflow-x-auto rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <svg
              ref={svgRef}
              role="group"
              aria-label="Interactive evolutionary timeline of discovered algorithms and computing substrates from 2026 to 5026. Use arrow, Home, and End keys to move between nodes, and Enter or Space to select."
              className="w-full min-w-[700px] h-[420px] text-[#140f1f] dark:text-[#f5f3ff] select-none"
            />
          </div>

          {filteredNodes.length === 0 && (
            <div className="p-4 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] text-center space-y-2.5 text-xs text-[#5a5170] dark:text-[#a69cbe]">
              <p className="break-words">
                No discoveries match{' '}
                {searchQuery.trim()
                  ? `“${searchQuery.trim()}”`
                  : 'the active filters'}
                . Clear filters to inspect the full 3,000-year timeline.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDomainFilter('all');
                  setStatusMessage('Cleared all temporal database filters.');
                }}
                className="px-3.5 py-1.5 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/60 text-xs font-semibold text-violet-700 dark:text-violet-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>

        {/* Discovery Explorer Panel (4 cols) */}
        <div className="xl:col-span-4 amoled-surface rounded-2xl p-5 sm:p-6 space-y-5 min-w-0">
          <div className="space-y-1.5 border-b border-[#e4ddf5] dark:border-[#26193f] pb-4 min-w-0">
            <div className="text-xs font-mono tabular-nums text-violet-700 dark:text-violet-400 break-words">
              Year {selectedNode.eraYear} · {selectedNode.domainLabel} ·{' '}
              {selectedNode.maturity}
            </div>
            <h3 className="text-lg font-bold text-[#140f1f] dark:text-white leading-snug break-words">
              {selectedNode.name}
            </h3>
            <div className="text-xs font-mono font-semibold text-purple-700 dark:text-purple-300 tabular-nums break-words">
              {selectedNode.complexityOrMetric}
            </div>
          </div>

          <div className="space-y-3 text-xs leading-relaxed text-[#362f47] dark:text-[#d8d0ea]">
            <p className="break-words">{selectedNode.summary}</p>
            <div className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] space-y-1">
              <div className="font-bold text-[#140f1f] dark:text-white">
                Discovered Mechanism
              </div>
              <p className="text-[#5a5170] dark:text-[#a69cbe] break-words">
                {selectedNode.breakthroughMechanism}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-violet-600/10 border border-violet-500/35 space-y-1">
              <div className="font-bold text-violet-800 dark:text-violet-300">
                Application &amp; Web Evolution Impact
              </div>
              <p className="text-[#140f1f] dark:text-[#f5f3ff] break-words">
                {selectedNode.applicationImpact}
              </p>
            </div>
          </div>

          {/* Ancestor & Descendant Lineage Links */}
          {(predecessors.length > 0 || descendants.length > 0) && (
            <div className="space-y-2.5 pt-2 border-t border-[#e4ddf5] dark:border-[#26193f]">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#5a5170] dark:text-[#a69cbe]">
                <GitBranch size={13} aria-hidden="true" />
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
                        onClick={() => handleSelectLineageNode(p.id, p.name)}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-[11px] font-medium text-[#140f1f] dark:text-white cursor-pointer text-left break-words max-w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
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
                        onClick={() => handleSelectLineageNode(d.id, d.name)}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-[11px] font-medium text-violet-700 dark:text-violet-300 cursor-pointer text-left break-words max-w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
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
            className="w-full py-2.5 px-4 rounded-xl amoled-btn-primary text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
          >
            <PlayCircle size={15} aria-hidden="true" />
            <span>Launch {selectedNode.eraYear} Era Interview</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Accessible Discovery Ledger Strip */}
      <div className="amoled-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#140f1f] dark:text-white flex items-center gap-2">
            <Sparkles
              size={15}
              aria-hidden="true"
              className="text-violet-700 dark:text-violet-400 shrink-0"
            />
            <span>Indexed Discoveries Ledger</span>
          </h3>
          <span className="text-xs font-mono tabular-nums text-[#5a5170] dark:text-[#a69cbe]">
            {filteredNodes.length}{' '}
            {filteredNodes.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {filteredNodes.length === 0 ? (
          <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] py-4 text-center">
            No indexed discoveries match the current filters.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredNodes.map((node) => {
              const active = node.id === selectedNode.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedId(node.id);
                    setStatusMessage(`Selected ${node.name}.`);
                  }}
                  className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    active
                      ? 'bg-violet-600/12 border-violet-500'
                      : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/60'
                  }`}
                >
                  <div className="text-[11px] font-mono tabular-nums text-violet-700 dark:text-violet-400 truncate">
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
        )}
      </div>
    </div>
  );
}
