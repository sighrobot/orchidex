import { Metadata } from 'next';
import Link from 'next/link';

import { Padded } from 'components/container/container';
import { H2, H3 } from 'components/layout';
import { APP_TITLE } from 'lib/constants';
import { ERRATA_PAGES, errataHref } from 'lib/errata';
import { fetchErrata } from 'lib/queries/errata';

import { fmt, formatCountedAt } from './components';
import { ERRATA_CONTENT } from './content';
import style from './style.module.scss';

export const metadata: Metadata = {
  description: `The records on ${APP_TITLE} that don't fit cleanly: names that mean more than one orchid or none, records that contradict each other, and data the source has lost.`,
  title: `Errata - ${APP_TITLE}`,
};

export default async function Errata() {
  const errata = await fetchErrata();

  return (
    <>
      <Padded>
        <H2>Errata</H2>
      </Padded>

      <div className={style.errata}>
        <p>
          Orchidex joins two sources: WCVP decides what is a species, and the
          RHS register decides hybrids and their parentage. Almost every record
          fits. These are the ones that don’t, yet. Each is shown as its source
          gives it, and nothing here is guessed: a link that can’t be made for
          certain is left out.
        </p>
        <p className={style.muted}>
          Counted from the current data daily, last at{' '}
          {formatCountedAt(errata.countedAt)}.
        </p>

        {ERRATA_PAGES.map((page) => (
          <section key={page.slug} className={style.section}>
            <H3>
              <Link href={errataHref(page.slug)}>{page.title}</Link>
            </H3>
            <p>{page.about}</p>
            <table className={`${style.table} ${style.summary}`}>
              <tbody>
                {page.sections.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={errataHref(page.slug, s.id)}>{s.title}</Link>
                    </td>
                    <td className={style.number}>
                      {fmt(ERRATA_CONTENT[s.id].count(errata))}
                    </td>
                    <td className={style.muted}>{s.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </>
  );
}
