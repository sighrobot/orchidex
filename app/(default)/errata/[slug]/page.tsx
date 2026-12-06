import { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Padded } from 'components/container/container';
import { H2, H3 } from 'components/layout';
import { APP_TITLE } from 'lib/constants';
import { ERRATA_PAGES } from 'lib/errata';
import { fetchErrata } from 'lib/queries/errata';

import { formatCountedAt, plural } from '../components';
import { ERRATA_CONTENT } from '../content';
import { SectionTitle } from '../table';
import style from '../style.module.scss';

type Params = Promise<{ slug: string }>;

const findPage = (slug: string) => ERRATA_PAGES.find((p) => p.slug === slug);

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const page = findPage((await params).slug);
  return page
    ? { title: `${page.title} - Errata - ${APP_TITLE}`, description: page.about }
    : {};
}

export default async function ErrataPage({ params }: { params: Params }) {
  const page = findPage((await params).slug);
  if (!page) {
    notFound();
  }

  const errata = await fetchErrata();

  return (
    <>
      <Padded>
        <H2>{page.title}</H2>
      </Padded>

      <div className={style.errata}>
        <p>{page.about}</p>
        <p className={style.muted}>
          Counted from the current data daily, last at{' '}
          {formatCountedAt(errata.countedAt)}.
        </p>

        {page.sections.map((s) => {
          const content = ERRATA_CONTENT[s.id];
          const count = content.count(errata);
          return (
            <section key={s.id} id={s.id} className={style.section}>
              <SectionTitle
                title={
                  <H3>
                    {s.title}{' '}
                    <span className={style.count}>
                      {/* "parent references" -> "parent reference" */}
                      {plural(count, s.unit.replace(/s$/, ''), s.unit)}
                    </span>
                  </H3>
                }
              >
                {content.body(errata)}
              </SectionTitle>
            </section>
          );
        })}
      </div>
    </>
  );
}
