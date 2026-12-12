'use client';

import cn from 'classnames';
import React from 'react';

import style from './report.module.scss';

// A layout for pages with a lot to say about one subject (a person, a
// genus, an orchid): a header with the subject's key figures, then sections
// listed in a sticky contents column. Each section opens with a sentence
// that states its finding, and lays its content out in panels on a 12-column
// grid.
//
//   <ReportHeader title=… summary=… figures={[…]} />
//   <ReportBody sections={[{ id, label }]}>
//     <Section id=… title=… lede=…>
//       <Panel span={8} label=…>…</Panel>
//       <Panel span={4} label=…>…</Panel>
//     </Section>
//   </ReportBody>

export type Figure = {
  label: string;
  value: React.ReactNode;
  // A short line under the value, e.g. what it's out of.
  note?: React.ReactNode;
};

export const Figures = ({
  figures,
  className,
}: {
  figures: Figure[];
  className?: string;
}) => (
  <dl className={cn(style.figures, className)}>
    {figures.map(({ label, value, note }) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>
          {value}
          {note && <small>{note}</small>}
        </dd>
      </div>
    ))}
  </dl>
);

export const ReportHeader = ({
  title,
  summary,
  figures,
}: {
  title: React.ReactNode;
  summary?: React.ReactNode;
  figures?: Figure[];
}) => (
  <header className={style.header}>
    <h1 className={style.title}>{title}</h1>
    {summary && <p className={style.summary}>{summary}</p>}
    {figures && <Figures figures={figures} />}
  </header>
);

export type ReportSectionLink = { id: string; label: string; hidden?: boolean };

// The sections, with the contents column marking the one in view.
export const ReportBody = ({
  sections,
  children,
}: {
  sections: ReportSectionLink[];
  children: React.ReactNode;
}) => {
  const shown = sections.filter((s) => !s.hidden);
  const [active, setActive] = React.useState(shown[0]?.id);

  React.useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length) setActive(visible[0].target.id);
      },
      // The section in the top third of the screen is the current one.
      { rootMargin: '0px 0px -66% 0px' },
    );
    shown.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [shown.map((s) => s.id).join()]);

  return (
    <div className={style.body}>
      <nav aria-label='Sections' className={style.contents}>
        <ol>
          {shown.map(({ id, label }) => (
            <li key={id}>
              <a
                aria-current={active === id ? 'true' : undefined}
                href={`#${id}`}
              >
                {label}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className={style.sections}>{children}</div>
    </div>
  );
};

export const Section = ({
  id,
  title,
  lede,
  children,
}: {
  id: string;
  title: string;
  // The section's finding, in a sentence.
  lede?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <section aria-labelledby={`${id}-title`} className={style.section} id={id}>
    <h2 className={style.sectionTitle} id={`${id}-title`}>
      {title}
    </h2>
    {lede && <p className={style.lede}>{lede}</p>}
    <div className={style.grid}>{children}</div>
  </section>
);

// A block of a section: 12 columns is the full width. Panels stack on
// narrow screens.
export const Panel = ({
  span = 12,
  label,
  note,
  children,
}: {
  span?: 3 | 4 | 6 | 8 | 9 | 12;
  label?: React.ReactNode;
  note?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <div className={cn(style.panel, style[`span${span}`])}>
    {label && <h3 className={style.panelLabel}>{label}</h3>}
    {children}
    {note && <p className={style.note}>{note}</p>}
  </div>
);

// A ranked list as bars: a comparison reads faster as lengths than as a
// column of numbers.
export type Bar = {
  key: string;
  label: React.ReactNode;
  value: number;
  display?: string;
};

export const BarList = ({
  bars,
  limit = 8,
  unit,
}: {
  bars: Bar[];
  limit?: number;
  unit?: [string, string];
}) => {
  const [all, setAll] = React.useState(false);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const shown = all ? bars : bars.slice(0, limit);

  return (
    <>
      <ol className={style.bars}>
        {shown.map((b) => (
          <li key={b.key}>
            <span className={style.barLabel}>{b.label}</span>
            <span className={style.barValue}>
              {b.display ?? b.value.toLocaleString()}
              {unit && ` ${b.value === 1 ? unit[0] : unit[1]}`}
            </span>
            <span aria-hidden className={style.barTrack}>
              <span style={{ width: `${(b.value / max) * 100}%` }} />
            </span>
          </li>
        ))}
      </ol>
      {bars.length > limit && (
        <button
          className={style.more}
          onClick={() => setAll(!all)}
          type='button'
        >
          {all ? 'Show fewer' : `Show all ${bars.length.toLocaleString()}`}
        </button>
      )}
    </>
  );
};

export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className={style.empty}>{children}</p>
);
