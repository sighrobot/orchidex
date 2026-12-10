import type { BreederNetworkData } from 'lib/breederNetwork';

import type { Theme } from '../genus-tree/draw';
import type { Network } from './graph';

// The breeder network's views beside the stack, and what each is given.
export type ViewName = 'stack' | 'map' | 'timeline' | 'flow';

export const VIEWS: { view: ViewName; label: string; title: string }[] = [
  { view: 'stack', label: 'Stack', title: 'Eras stacked, the most used at the core' },
  { view: 'map', label: 'Map', title: 'Breeders near those whose plants they shared' },
  { view: 'timeline', label: 'Timeline', title: 'When each bred, and how widely their plants were used' },
  { view: 'flow', label: 'Flow', title: 'One breeder: whose plants came in, who took theirs' },
];

export type Hover = { i: number; x: number; y: number };

export type ViewProps = {
  net: Network;
  data: BreederNetworkData;
  min: number;
  colors: { groupOf: Uint8Array; palette: string[] };
  theme: Theme;
  // A node of net.graph.
  selected: number | null;
  onSelect: (i: number | null) => void;
  onHover: (h: Hover | null) => void;
};
