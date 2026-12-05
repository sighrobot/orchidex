import { Metadata } from 'next';
import Link from 'next/link';

import { Padded } from 'components/container/container';
import { H2, H3 } from 'components/layout';
import { CHANGELOG } from 'lib/changelog';
import { APP_TITLE } from 'lib/constants';

import style from './style.module.scss';

export const metadata: Metadata = {
  title: `Changelog - ${APP_TITLE}`,
  description: 'New features and improvements to Orchidex since its launch.',
};

const formatDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

// Turns an item's [text](/path) links into <Link>s; the rest stays text.
const renderItem = (item: string) =>
  item.split(/(\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    return link ? (
      <Link key={i} href={link[2]}>
        {link[1]}
      </Link>
    ) : (
      part
    );
  });

// Entries grouped under their year, newest first.
const byYear = CHANGELOG.reduce<[string, typeof CHANGELOG][]>(
  (years, entry) => {
    const year = entry.date.slice(0, 4);
    const last = years[years.length - 1];
    if (last?.[0] === year) last[1].push(entry);
    else years.push([year, [entry]]);
    return years;
  },
  [],
);

export default function Changelog() {
  return (
    <>
      <Padded>
        <H2>Changelog</H2>
        <p className={style.intro}>
          New features and improvements since Orchidex launched in March 2021.
        </p>
      </Padded>

      <div className={style.changelog}>
        {byYear.map(([year, entries]) => (
          <section key={year} aria-labelledby={`year-${year}`}>
            <h3 id={`year-${year}`} className={style.year}>
              {year}
            </h3>
            {entries.map((entry) => (
              <article key={entry.date + entry.title} className={style.entry}>
                <time dateTime={entry.date} className={style.date}>
                  {formatDate(entry.date)}
                </time>
                <div>
                  <H3>{entry.title}</H3>
                  <ul>
                    {entry.items.map((item) => (
                      <li key={item}>{renderItem(item)}</li>
                    ))}
                  </ul>
                </div>
              </article>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}
