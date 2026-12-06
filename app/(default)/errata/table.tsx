'use client';

import React, { createContext, useContext, useState } from 'react';

import style from './style.module.scss';

// Rows per page.
const PAGE_SIZE = 5;

const fmt = (n: number) => n.toLocaleString('en-US');

// Slots in the pager. Always this many once there are more pages, so the
// buttons stay where they are as the page changes.
const SLOTS = 7;

// The page numbers to show, null for a gap ("…"): every page if they fit,
// else the first, the last, and the current one with a neighbour either side,
// padded from the near end so there are always SLOTS.
const pageList = (page: number, pages: number): (number | null)[] => {
  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (pages <= SLOTS) return range(1, pages);
  if (page <= 4) return [...range(1, 5), null, pages];
  if (page >= pages - 3) return [1, null, ...range(pages - 4, pages)];
  return [1, null, page - 1, page, page + 1, null, pages];
};

// The title of the section a table is in, shown in the table's heading row.
const TitleContext = createContext<React.ReactNode>(null);

export const SectionTitle = ({
  title,
  children,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
}) => <TitleContext.Provider value={title}>{children}</TitleContext.Provider>;

// A table that shows its rows a page at a time. The rows arrive already
// rendered on the server; paging only picks which of them are on screen.
// Column widths are fixed, so the columns don't move as the rows on screen
// change: `widths` gives each as a percent of the table, a CSS length, or null
// for a share of what's left. Below `minWidth` the table scrolls sideways
// rather than squeeze its columns.
export const Table = ({
  head,
  rows,
  widths,
  minWidth = '640px',
  middle = [],
}: {
  head: string[];
  rows: React.ReactNode[][];
  widths: (number | string | null)[];
  minWidth?: string;
  // Columns whose cells are centred vertically rather than top-aligned.
  middle?: number[];
}) => {
  const [page, setPage] = useState(1);
  const title = useContext(TitleContext);

  if (rows.length === 0) {
    return (
      <>
        <div className={style.heading}>{title}</div>
        <p className={style.muted}>None.</p>
      </>
    );
  }

  const pages = Math.ceil(rows.length / PAGE_SIZE);
  const first = (page - 1) * PAGE_SIZE;
  const shown = rows.slice(first, first + PAGE_SIZE);

  const button = (to: number, label: React.ReactNode, aria: string) => (
    <button
      type='button'
      className={style.pageButton}
      aria-label={aria}
      aria-current={to === page ? 'page' : undefined}
      disabled={to < 1 || to > pages}
      onClick={() => setPage(to)}
    >
      {label}
    </button>
  );

  return (
    <>
      <div className={style.heading}>
        {title}
      {pages > 1 && (
        <nav
          className={style.pager}
          aria-label='Table pages'
          // Every slot as wide as the largest page number needs.
          style={{ '--slot': `${String(pages).length + 2}ch` } as React.CSSProperties}
        >
          {button(page - 1, '‹', 'Previous page')}
          {pageList(page, pages).map((p, i) =>
            p === null ? (
              <span key={`gap${i}`} className={style.gap}>
                …
              </span>
            ) : (
              <React.Fragment key={p}>
                {button(p, fmt(p), `Page ${p}`)}
              </React.Fragment>
            ),
          )}
          {button(page + 1, '›', 'Next page')}
        </nav>
      )}
      </div>
      <div className={style.scroll}>
        <table
          className={`${style.table} ${style.fixed}`}
          style={{ minWidth }}
        >
          <colgroup>
            {widths.map((w, i) => (
              <col
                key={i}
                style={
                  w === null
                    ? undefined
                    : { width: typeof w === 'number' ? `${w}%` : w }
                }
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((cells, i) => (
              <tr key={first + i}>
                {cells.map((cell, j) => (
                  <td
                    key={j}
                    className={middle.includes(j) ? style.middle : undefined}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};
