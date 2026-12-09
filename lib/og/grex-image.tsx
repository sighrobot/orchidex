// A grex's preview image for link previews (Open Graph and X cards): a
// two-generation ancestry tree that grows toward the grex, grandparents
// small, parents medium, and the grex as a card in its kind's colour with
// "Registered <date> by <registrant> (<originator>)" on a tab beneath it.
// Every outer margin is PAD and the generations are evenly spaced.
//
// Rendered by next/og (Satori): a div with more than one child needs
// display: flex, and the fonts must be .woff (assets/fonts).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { formatName, repairMalformedNaturalHybridEpithet } from 'lib/string';
import type { Grex, Kind } from 'lib/types';
import type { GrexTree, TreeNode } from 'lib/queries/grex';

export const GREX_IMAGE_SIZE = { width: 1200, height: 630 };

// Registrations get an image; species and natural hybrids keep the site's.
export const hasGrexImage = (grex: Grex) =>
  !!grex.date_of_registration &&
  (grex.kind === 'primary' ||
    grex.kind === 'complex' ||
    grex.kind === 'hybrid');

const W = GREX_IMAGE_SIZE.width;
const H = GREX_IMAGE_SIZE.height;
const PAD = 48;
const INNER_W = W - PAD * 2;

// Sizes by generation: they grow toward the grex.
const GP = { h: 84, size: 22, radius: 10 };
const P = { h: 100, size: 27, radius: 12 };
const SUBJ = { h: 124, size: 38, radius: 16, minW: 600, padX: 36 };
const TAB = { h: 58, size: 27, inset: 12, padX: 28 };
const SUBJ_Y = H - PAD - TAB.h - SUBJ.h;
const COL_GAP = 24;

// A rough width per character, in ems, to step a long line down a size
// before it outgrows the image.
const EM_PER_CHAR = 0.52;
const fit = (text: string, size: number, width: number) =>
  Math.min(size, Math.floor(width / (text.length * EM_PER_CHAR)));

// Colours as getGrexColor in components/viz/ancestry.tsx.
const PINK = '239, 133, 180';
const BLUE_PRIMARY = '130, 168, 248';
const BLUE_NATURAL = '91, 175, 248';
const GREEN = '103, 187, 110';
const GREY = '#97999a';
const EDGE = '#d4d4d4';
const EDGE_W = 3;

type Node = Pick<TreeNode, 'genus' | 'epithet' | 'kind' | 'is_intergeneric'>;

const isUnknown = (n?: Node | null) => !n || (n.kind as string) === 'unknown';

const fill = (n: Node) => {
  if (n.is_intergeneric) {
    if (n.kind === 'primary')
      return `linear-gradient(to bottom right, rgb(${PINK}), rgb(${BLUE_PRIMARY}))`;
    if (n.kind === 'natural')
      return `linear-gradient(to right, rgb(${PINK}), rgb(${BLUE_NATURAL}))`;
    return `rgb(${PINK})`;
  }
  const rgb = { primary: BLUE_PRIMARY, natural: BLUE_NATURAL, species: GREEN }[
    n.kind as Kind
  ];
  return rgb ? `rgb(${rgb})` : GREY;
};

// The tab: the grex's colour, pale, with its text in a dark shade of it.
const tint = (n: Node) => {
  const rgb = n.is_intergeneric
    ? PINK
    : ({ primary: BLUE_PRIMARY, natural: BLUE_NATURAL, species: GREEN }[
        n.kind as Kind
      ] ?? '151, 153, 154');
  return `rgba(${rgb}, 0.18)`;
};
const ink = (n: Node) => {
  const rgb = n.is_intergeneric
    ? '176, 62, 116'
    : ({
        primary: '52, 92, 190',
        natural: '30, 110, 180',
        species: '46, 118, 54',
      }[n.kind as Kind] ?? '80, 82, 84');
  return `rgb(${rgb})`;
};

// The abbreviated name, as the site shows it elsewhere.
const shortName = (n: Node) =>
  formatName({
    genus: n.genus,
    epithet: repairMalformedNaturalHybridEpithet(n),
  }).short;

// Botanical style: the genus italic, a species' or natural hybrid's epithet
// italic (but not its ×), a grex's epithet roman.
const nameParts = (n: Node) => {
  const { genus, epithet } = shortName(n);
  const latin = n.kind === 'species' || n.kind === 'natural';
  return [
    <span key='g' style={{ fontStyle: 'italic' }}>
      {genus}
    </span>,
    ...epithet.split(' ').map((w, i) => (
      <span
        key={i}
        style={{ fontStyle: latin && w !== '×' ? 'italic' : 'normal' }}
      >
        {w}
      </span>
    )),
  ];
};

// As components/grex/date: "Dec 7 2026".
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const regDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return `${MONTHS[m - 1]} ${day} ${y}`;
};

const TreeBox = ({
  n,
  x,
  y,
  w,
  gen,
}: {
  n?: Node | null;
  x: number;
  y: number;
  w: number;
  gen: typeof GP;
}) => (
  <div
    style={{
      position: 'absolute',
      left: x,
      top: y,
      width: w,
      height: gen.h,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '0 18px',
      overflow: 'hidden',
      borderRadius: gen.radius,
      fontSize: gen.size,
      lineHeight: 1.15,
      ...(isUnknown(n)
        ? { background: 'white', color: GREY, border: `2px dashed ${GREY}` }
        : { background: fill(n!), color: 'white' }),
    }}
  >
    {isUnknown(n) ? (
      'Unknown'
    ) : (
      <span
        style={{
          display: 'flex',
          width: '100%',
          flexWrap: 'wrap',
          justifyContent: 'center',
          columnGap: '0.28em',
          textAlign: 'center',
        }}
      >
        {nameParts(n!)}
      </span>
    )}
  </div>
);

// The grex and its registration tab, as one card. It is at least SUBJ.minW
// wide and grows, centred, to fit its name or the tab's line, whichever is
// wider; past the image's width, they step down a size.
const GrexCard = ({ grex }: { grex: Grex }) => {
  const date = regDate(grex.date_of_registration);
  const reg = grex.registrant_name;
  const orig =
    grex.originator_name && grex.originator_name !== reg
      ? grex.originator_name
      : '';
  const line = `Registered ${date}${reg ? ` by ${reg}` : ''}${orig ? ` (${orig})` : ''}`;
  const titleSize = fit(
    shortName(grex).full,
    SUBJ.size,
    INNER_W - SUBJ.padX * 2,
  );
  const tabSize = fit(line, TAB.size, INNER_W - TAB.inset * 2 - TAB.padX * 2);
  const word = (text: string, weight = 300) => (
    <span style={{ flexShrink: 0, whiteSpace: 'nowrap', fontWeight: weight }}>
      {text}
    </span>
  );

  return (
    <div
      style={{
        position: 'absolute',
        left: PAD,
        top: SUBJ_Y,
        width: INNER_W,
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          maxWidth: INNER_W,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            height: SUBJ.h,
            minWidth: SUBJ.minW,
            padding: `0 ${SUBJ.padX}px`,
            borderRadius: SUBJ.radius,
            fontSize: titleSize,
            fontWeight: 400,
            background: fill(grex),
            color: 'white',
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.18)',
          }}
        >
          <span
            style={{
              display: 'flex',
              columnGap: '0.28em',
              whiteSpace: 'nowrap',
            }}
          >
            {nameParts(grex)}
          </span>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            height: TAB.h,
            margin: `0 ${TAB.inset}px`,
            padding: `0 ${TAB.padX}px`,
            columnGap: '0.3em',
            borderRadius: '0 0 12px 12px',
            background: tint(grex),
            fontSize: tabSize,
            color: ink(grex),
          }}
        >
          {word('Registered')}
          {word(date, 400)}
          {reg ? word('by') : null}
          {reg ? word(reg, 400) : null}
          {orig ? word(`(${orig})`) : null}
        </div>
      </div>
    </div>
  );
};

export const GrexImage = ({ grex }: { grex: GrexTree }) => {
  const parents = [grex.seed, grex.pollen];
  // A parent's own parents, where an edge names either.
  const grandparents = (p?: TreeNode | null) =>
    !isUnknown(p) && (p!.seed || p!.pollen) ? [p!.seed, p!.pollen] : null;
  const hasGp = parents.some((p) => grandparents(p));

  const gpW = (INNER_W - COL_GAP * 3) / 4;
  const gpY = PAD;
  // Equal gaps between generations; without grandparents the parents sit on
  // the top margin.
  const genGap = hasGp ? (SUBJ_Y - PAD - GP.h - P.h) / 2 : SUBJ_Y - PAD - P.h;
  const pY = SUBJ_Y - genGap - P.h;
  const pW = hasGp ? 340 : 420;

  const boxes: {
    n?: Node | null;
    x: number;
    y: number;
    w: number;
    gen: typeof GP;
  }[] = [];
  const edges: string[] = [];
  const link = (x1: number, y1: number, x2: number, y2: number) => {
    const ym = (y1 + y2) / 2;
    edges.push(`M${x1} ${y1} V${ym} H${x2} V${y2}`);
  };

  parents.forEach((p, i) => {
    const slotL = PAD + i * 2 * (gpW + COL_GAP);
    const cx = hasGp
      ? slotL + gpW + COL_GAP / 2
      : PAD + INNER_W * (i === 0 ? 0.27 : 0.73);
    boxes.push({ n: p, x: cx - pW / 2, y: pY, w: pW, gen: P });
    link(cx, pY + P.h, W / 2, SUBJ_Y);

    grandparents(p)?.forEach((gp, j) => {
      const x = slotL + j * (gpW + COL_GAP);
      boxes.push({ n: gp, x, y: gpY, w: gpW, gen: GP });
      link(x + gpW / 2, gpY + GP.h, cx, pY);
    });
  });

  return (
    <div
      style={{
        display: 'flex',
        position: 'relative',
        width: W,
        height: H,
        background: 'white',
        color: 'black',
        fontFamily: 'IBM Plex Sans',
        fontWeight: 300,
      }}
    >
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        style={{ position: 'absolute', left: 0, top: 0 }}
      >
        {edges.map((d, i) => (
          <path
            key={i}
            d={d}
            stroke={EDGE}
            strokeWidth={EDGE_W}
            fill='none'
            strokeLinejoin='round'
          />
        ))}
      </svg>
      {boxes.map((b, i) => (
        <TreeBox key={i} {...b} />
      ))}
      <GrexCard grex={grex} />
    </div>
  );
};

// What the image shows, for its alt text: "Ancestry of Paph. Shen-Liu
// Wenshankolo (Paph. wenshanense × Paph. kolopakingii)".
export const grexImageAlt = (grex: Grex) => {
  // An unknown parent is a placeholder node whose name is "na".
  const parent = (genus?: string, epithet?: string, kind?: Kind | null) =>
    genus && epithet && (kind as string) !== 'unknown'
      ? formatName({ genus, epithet }).short.full
      : 'unknown';
  return `Ancestry of ${shortName(grex).full} (${parent(
    grex.seed_parent_genus,
    grex.seed_parent_epithet,
    grex.seed_parent_kind,
  )} × ${parent(grex.pollen_parent_genus, grex.pollen_parent_epithet, grex.pollen_parent_kind)})`;
};

// IBM Plex Sans, as the site uses, in the weights and styles the image does.
// Satori takes .woff, not .woff2.
const FONT_FILES = [
  ['ibm-plex-sans-latin-300-normal.woff', 300, 'normal'],
  ['ibm-plex-sans-latin-300-italic.woff', 300, 'italic'],
  ['ibm-plex-sans-latin-400-normal.woff', 400, 'normal'],
  ['ibm-plex-sans-latin-400-italic.woff', 400, 'italic'],
  ['ibm-plex-sans-latin-ext-300-normal.woff', 300, 'normal'],
  ['ibm-plex-sans-latin-ext-300-italic.woff', 300, 'italic'],
  ['ibm-plex-sans-latin-ext-400-normal.woff', 400, 'normal'],
  ['ibm-plex-sans-latin-ext-400-italic.woff', 400, 'italic'],
] as const;

let fonts: Promise<
  {
    name: string;
    data: Buffer;
    weight: 300 | 400;
    style: 'normal' | 'italic';
  }[]
> | null = null;

export const loadGrexImageFonts = () =>
  (fonts ??= Promise.all(
    FONT_FILES.map(async ([file, weight, style]) => ({
      name: 'IBM Plex Sans',
      data: await readFile(join(process.cwd(), 'assets/fonts', file)),
      weight,
      style,
    })),
  ).catch((e) => {
    // Try again next time rather than keep the failure.
    fonts = null;
    throw e;
  }));
