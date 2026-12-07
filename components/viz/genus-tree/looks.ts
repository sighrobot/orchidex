import type { Orientation } from './layout';

// How the flat (2D) views draw a node, and how far apart nodes sit.
//
//   boxes  a named box per orchid, readable at a glance
//   dots   a small dot per orchid, ~40× denser, names as you zoom in
export type Look = {
  shape: 'box' | 'dot';
  nodeWidth: number;
  nodeHeight: number;
  colGap: number;
  rowGap: number;
  // Space between generations, for the links to run through.
  bandGap: Record<Orientation, number>;
  // The most a fit to the whole tree or a lineage zooms in.
  maxFit: number;
  maxZoom: number;
};

export const BOXES: Look = {
  shape: 'box',
  nodeWidth: 120,
  nodeHeight: 30,
  colGap: 12,
  rowGap: 14,
  bandGap: { vertical: 160, horizontal: 220 },
  maxFit: 1.5,
  maxZoom: 2.5,
};

export const DOTS: Look = {
  shape: 'dot',
  nodeWidth: 7,
  nodeHeight: 7,
  colGap: 7,
  rowGap: 7,
  bandGap: { vertical: 48, horizontal: 60 },
  maxFit: 6,
  maxZoom: 14,
};
