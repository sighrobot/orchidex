// A registered hybrid's link preview: its parents and grandparents above it,
// and its registration on a tab beneath. Rendered by next/og (Satori), which
// needs display: flex on any div with several children, and .woff fonts.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { formatName, repairMalformedNaturalHybridEpithet } from 'lib/string';
import type { Grex } from 'lib/types';
import type { GrexTree, TreeNode } from 'lib/queries/grex';

export const GREX_IMAGE_SIZE = { width: 1200, height: 630 };

export const hasGrexImage = (grex: Grex) =>
  !!grex.date_of_registration &&
  ['primary', 'complex', 'hybrid'].includes(grex.kind as string);

const W = GREX_IMAGE_SIZE.width;
const H = GREX_IMAGE_SIZE.height;
const PAD = 48;
const INNER_W = W - PAD * 2;

const GP = { h: 84, size: 22, radius: 10 };
const P = { h: 100, size: 27, radius: 12 };
const SUBJ = { h: 124, size: 38, radius: 16, minW: 600, padX: 36 };
const TAB = { h: 58, size: 27, inset: 12, padX: 28 };
const SUBJ_Y = H - PAD - TAB.h - SUBJ.h;
const COL_GAP = 24;

// A rough width per character, in ems: a line that would outgrow the image
// steps down a size.
const EM_PER_CHAR = 0.52;
const fit = (text: string, size: number, width: number) =>
  Math.min(size, Math.floor(width / (text.length * EM_PER_CHAR)));

// Colours as getGrexColor in components/viz/ancestry.tsx; the tab's text is
// a dark shade of its node's.
const PINK = '239, 133, 180';
const BLUE_PRIMARY = '130, 168, 248';
const BLUE_NATURAL = '91, 175, 248';
const KIND_RGB: Record<string, string> = {
  primary: BLUE_PRIMARY,
  natural: BLUE_NATURAL,
  species: '103, 187, 110',
};
const KIND_INK: Record<string, string> = {
  primary: '52, 92, 190',
  natural: '30, 110, 180',
  species: '46, 118, 54',
};
const GREY = '#97999a';
const EDGE = '#d4d4d4';

// The placeholder node for an unknown parent has kind 'unknown'.
const isUnknown = (n?: TreeNode | null) =>
  !n || (n.kind as string) === 'unknown';

const rgb = (n: TreeNode) =>
  n.is_intergeneric ? PINK : (KIND_RGB[n.kind as string] ?? '151, 153, 154');

const fill = (n: TreeNode) => {
  if (n.is_intergeneric && n.kind === 'primary')
    return `linear-gradient(to bottom right, rgb(${PINK}), rgb(${BLUE_PRIMARY}))`;
  if (n.is_intergeneric && n.kind === 'natural')
    return `linear-gradient(to right, rgb(${PINK}), rgb(${BLUE_NATURAL}))`;
  return `rgb(${rgb(n)})`;
};

const ink = (n: TreeNode) =>
  `rgb(${n.is_intergeneric ? '176, 62, 116' : (KIND_INK[n.kind as string] ?? '80, 82, 84')})`;

const shortName = (n: TreeNode) =>
  formatName({
    genus: n.genus,
    epithet: repairMalformedNaturalHybridEpithet(n),
  }).short;

// The genus italic, a species' or natural hybrid's epithet italic (but not
// its ×), a grex's epithet roman.
const nameParts = (n: TreeNode) => {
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
const regDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  const month = new Date(Date.UTC(y, m - 1)).toLocaleString('en-US', {
    month: 'short',
    timeZone: 'UTC',
  });
  return `${month} ${day} ${y}`;
};

const TreeBox = ({
  n,
  x,
  y,
  w,
  gen,
}: {
  n?: TreeNode | null;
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

// The grex and its tab: at least SUBJ.minW wide, and wider for a long name
// or line.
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
            background: `rgba(${rgb(grex)}, 0.18)`,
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
  const grandparents = (p?: TreeNode | null) =>
    !isUnknown(p) && (p!.seed || p!.pollen) ? [p!.seed, p!.pollen] : null;
  const hasGp = parents.some((p) => grandparents(p));

  const gpW = (INNER_W - COL_GAP * 3) / 4;
  const gpY = PAD;
  // Without grandparents, the parents sit on the top margin.
  const genGap = hasGp ? (SUBJ_Y - PAD - GP.h - P.h) / 2 : SUBJ_Y - PAD - P.h;
  const pY = SUBJ_Y - genGap - P.h;
  const pW = hasGp ? 340 : 420;

  const boxes: {
    n?: TreeNode | null;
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
            strokeWidth={3}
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

// "Ancestry of Paph. Shen-Liu Wenshankolo (Paph. wenshanense × Paph. kolopakingii)"
export const grexImageAlt = (grex: Grex) => {
  const parent = (genus?: string, epithet?: string, kind?: string | null) =>
    genus && epithet && (kind as string) !== 'unknown'
      ? formatName({ genus, epithet }).short.full
      : 'unknown';
  return `Ancestry of ${shortName(grex).full} (${parent(
    grex.seed_parent_genus,
    grex.seed_parent_epithet,
    grex.seed_parent_kind,
  )} × ${parent(grex.pollen_parent_genus, grex.pollen_parent_epithet, grex.pollen_parent_kind)})`;
};

const FONT_FILES = [
  ['latin-300-normal', 300, 'normal'],
  ['latin-300-italic', 300, 'italic'],
  ['latin-400-normal', 400, 'normal'],
  ['latin-400-italic', 400, 'italic'],
  ['latin-ext-300-normal', 300, 'normal'],
  ['latin-ext-300-italic', 300, 'italic'],
  ['latin-ext-400-normal', 400, 'normal'],
  ['latin-ext-400-italic', 400, 'italic'],
] as const;

export const loadGrexImageFonts = () =>
  Promise.all(
    FONT_FILES.map(async ([file, weight, style]) => ({
      name: 'IBM Plex Sans',
      data: await readFile(
        join(process.cwd(), `assets/fonts/ibm-plex-sans-${file}.woff`),
      ),
      weight,
      style,
    })),
  );
