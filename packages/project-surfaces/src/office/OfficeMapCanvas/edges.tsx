/**
 * Custom React Flow edge type for the OfficeMapCanvas.
 *
 * Extracted from OfficeMapCanvas.tsx to keep the main file under the
 * 2000-line hotspot guardrail.
 */
import {
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  type EdgeTypes,
  getBezierPath,
  Position,
} from '@xyflow/react';
import { Mail } from 'lucide-react';
import { useOfficeMapStore } from '../office-map-store';
import { OFFICE_COLOR } from './nodes.js';

type OfficeEdgeData = {
  color?: string | undefined;
  animated?: boolean | undefined;
  intensity?: number | undefined;
  label?: string | undefined;
};

export const edgeTypes: EdgeTypes = {
  wire: ({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    data,
    selected,
  }: EdgeProps<Edge<OfficeEdgeData>>) => {
    const color = data?.color || OFFICE_COLOR.primary;
    const animateEdges = useOfficeMapStore((s) => s.animateEdges);
    const isAnimated = data?.animated && animateEdges;
    const intensity = isAnimated ? Math.max(0.15, data?.intensity ?? 0.6) : 0;

    const [path, labelX, labelY] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition: sourcePosition ?? Position.Bottom,
      targetX,
      targetY,
      targetPosition: targetPosition ?? Position.Top,
      curvature: 0.28,
    });

    const dashLen = 5 + intensity * 7;
    const dashGap = 5 + intensity * 4;
    const period = dashLen + dashGap;
    const dur = `${Math.max(0.5, 1.6 - intensity).toFixed(2)}s`;

    return (
      <>
        {/* Base wire — always visible so the topology reads even when idle. */}
        <path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth={selected ? 2.8 : 1.6}
          strokeOpacity={selected ? 0.95 : 0.42}
          className="react-flow__edge-path"
        />
        {/* Flowing dashes when active — direction shows source → target. */}
        {intensity > 0.05 && (
          <path
            d={path}
            fill="none"
            stroke={color}
            strokeWidth={2.5}
            strokeOpacity={0.45 + intensity * 0.5}
            strokeDasharray={`${dashLen} ${dashGap}`}
            strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 ${2 + intensity * 4}px ${color})` }}
          >
            <animate
              attributeName="stroke-dashoffset"
              from={period}
              to="0"
              dur={dur}
              repeatCount="indefinite"
            />
          </path>
        )}
        {/* Label only on active flow — keeps idle wires uncluttered. */}
        {data?.label && intensity > 0.1 && (
          <EdgeLabelRenderer>
            <div
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              }}
              className="pointer-events-none max-w-[220px] truncate whitespace-nowrap rounded-full border border-border/70 bg-card/90 px-1.5 py-0.5 text-[8px] font-medium text-foreground backdrop-blur-sm"
            >
              {data.label}
            </div>
          </EdgeLabelRenderer>
        )}
      </>
    );
  },
  /**
   * Desk-to-desk mail: an arc that hops over the cards between the sender's and the
   * recipient's top edges, with an envelope riding it while the message is unread.
   */
  mailroute: ({
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    data,
    selected,
  }: EdgeProps<Edge<OfficeEdgeData>>) => {
    const color = data?.color || OFFICE_COLOR.warning;
    const pathId = `mailroute-${id.replace(/[^\w-]/g, '_')}`;
    const animateEdges = useOfficeMapStore((s) => s.animateEdges);
    const live = Boolean(data?.animated) && animateEdges;
    const span = Math.abs(targetX - sourceX);
    const lift = Math.min(220, 46 + span * 0.28);
    const peakY = Math.min(sourceY, targetY) - lift;
    const midX = (sourceX + targetX) / 2;
    const path = `M ${sourceX} ${sourceY} C ${sourceX} ${peakY}, ${targetX} ${peakY}, ${targetX} ${targetY}`;
    // The cubic's midpoint sits 3/4 of the way up its control points.
    const labelY = sourceY / 8 + targetY / 8 + (peakY * 3) / 4;
    return (
      <>
        <path
          id={pathId}
          d={path}
          fill="none"
          stroke={color}
          strokeWidth={selected ? 2.4 : 1.5}
          strokeOpacity={live ? 0.75 : 0.4}
          strokeDasharray="2 5"
          strokeLinecap="round"
          className="react-flow__edge-path"
        />
        {live && (
          <circle r={3.5} fill={color} style={{ filter: `drop-shadow(0 0 4px ${color})` }}>
            <animateMotion dur="2.4s" repeatCount="indefinite" rotate="auto">
              <mpath href={`#${pathId}`} />
            </animateMotion>
          </circle>
        )}
        {data?.label && (
          <EdgeLabelRenderer>
            <div
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${midX}px, ${labelY}px)`,
              }}
              className="office-topology__mail-label pointer-events-none flex max-w-[200px] items-center gap-1 truncate whitespace-nowrap rounded-full border border-warning/40 bg-card/95 px-1.5 py-0.5 text-[8px] font-medium text-foreground shadow-sm backdrop-blur-sm"
            >
              <Mail className="h-2.5 w-2.5 shrink-0 text-warning" aria-hidden="true" />
              <span className="truncate">{data.label}</span>
            </div>
          </EdgeLabelRenderer>
        )}
      </>
    );
  },
};
