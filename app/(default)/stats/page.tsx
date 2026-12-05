import { Metadata } from 'next';

import { Padded } from 'components/container/container';
import { H2, H3 } from 'components/layout';
import { APP_TITLE } from 'lib/constants';
import {
  BigGenus,
  fetchStats,
  Period,
  RegistrantPeriod,
  TreeStep,
} from 'lib/fetchers/stats';

import style from './style.module.scss';

// The figures move only when the registry is refreshed; rebuild them once a
// day. A database error fails the rebuild and keeps the last good page.
export const revalidate = 86400;

// The ancestry queries take several seconds each.
export const maxDuration = 60;

export const metadata: Metadata = {
  title: `Stats - ${APP_TITLE}`,
  description: `Figures on ${APP_TITLE}'s data, updated daily: who registers orchid hybrids, and how many ancestries can be traced back to species.`,
};

const num = (n: number) => Math.round(n).toLocaleString('en-US');
const pct = (part: number, whole: number) => {
  if (!whole) return '–';
  const p = (part / whole) * 100;
  return p > 0 && p < 0.05 ? '<0.1%' : `${p.toFixed(1)}%`;
};

const PERIODS: { key: Period; label: string }[] = [
  { key: 'all', label: 'All time' },
  { key: 'recent', label: 'Last 5 years' },
];

function BucketChart({
  data,
  label,
}: {
  data: RegistrantPeriod;
  label: string;
}) {
  const { registrants, registrations } = data.summary;
  // Bars share one scale, so a bar's length can be compared across both
  // measures and both periods.
  const scale = 50;

  return (
    <figure className={style.panel}>
      <figcaption>
        <strong>{label}</strong>
        <span>
          {num(registrations)} registrations · {num(registrants)} registrants
        </span>
      </figcaption>
      <table className={style.bars}>
        <thead>
          <tr>
            <th scope='col'>Grexes each</th>
            <th scope='col'>
              <span className={style.hidden}>Share</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {data.buckets.map((b) => {
            const sR = registrants ? (b.registrants / registrants) * 100 : 0;
            const sG = registrations
              ? (b.registrations / registrations) * 100
              : 0;
            return (
              <tr key={b.label}>
                <th scope='row'>{b.label}</th>
                <td>
                  <div
                    className={style.bar}
                    title={`${num(b.registrants)} registrants`}
                  >
                    <span
                      className={style.registrants}
                      style={{ width: `${(sR / scale) * 100}%` }}
                    />
                    <em>{b.registrants ? `${sR.toFixed(1)}%` : '–'}</em>
                  </div>
                  <div
                    className={style.bar}
                    title={`${num(b.registrations)} registrations`}
                  >
                    <span
                      className={style.registrations}
                      style={{ width: `${(sG / scale) * 100}%` }}
                    />
                    <em>{b.registrations ? `${sG.toFixed(1)}%` : '–'}</em>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </figure>
  );
}

const share = (g: BigGenus | undefined) =>
  g ? pct(g.complete, g.grexes) : '–';

function BigGenera({ today, fixed }: { today: TreeStep; fixed: TreeStep }) {
  const rows = today.big
    .map((g) => ({
      genus: g.genus,
      grexes: g.grexes,
      today: g,
      fixed: fixed.big.find((f) => f.genus === g.genus),
    }))
    .sort(
      (a, b) =>
        (b.fixed?.complete ?? 0) / b.grexes -
        (a.fixed?.complete ?? 0) / a.grexes,
    );

  return (
    <table className={style.table}>
      <thead>
        <tr>
          <th scope='col'>Genus</th>
          <th scope='col'>Grexes</th>
          <th scope='col'>Complete today</th>
          <th scope='col'>With fixes</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.genus}>
            <th scope='row'>{r.genus}</th>
            <td>{num(r.grexes)}</td>
            <td>{share(r.today)}</td>
            <td>{share(r.fixed)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function Stats() {
  const { asOf, recentSince, registrants, phalaenopsis, trees, quality } =
    await fetchStats();
  const [today, withFormulas, withRhs] = trees;
  const phalTotal = phalaenopsis.reduce((s, r) => s + r.records, 0);
  const top = registrants.all.top;
  const recentTop = registrants.recent.top;

  return (
    <>
      <Padded>
        <H2>Stats</H2>
        <p className={style.lead}>
          Figures on the data behind {APP_TITLE}, rebuilt daily from the
          registry. As of {asOf}.
        </p>
      </Padded>

      <article className={style.article}>
        <H3>Registrations per registrant</H3>
        <p>
          Most registrants register only a few grexes, while a small group
          accounts for most registrations. The last 5 years count registrations
          on or after {recentSince}.
        </p>

        <div className={style.legend}>
          <span>
            <i className={style.registrants} /> Share of registrants
          </span>
          <span>
            <i className={style.registrations} /> Share of registrations
          </span>
        </div>
        <div className={style.panels}>
          {PERIODS.map((p) => (
            <BucketChart
              key={p.key}
              data={registrants[p.key]}
              label={p.label}
            />
          ))}
        </div>

        <table className={style.table}>
          <thead>
            <tr>
              <th scope='col'>Per registrant</th>
              {PERIODS.map((p) => (
                <th key={p.key} scope='col'>
                  {p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['Median', (s) => num(s.median)],
                ['90th percentile', (s) => num(s.p90)],
                ['99th percentile', (s) => num(s.p99)],
                ['Mean', (s) => s.mean.toFixed(1)],
                ['Most by one registrant', (s) => num(s.max)],
              ] as [string, (s: RegistrantPeriod['summary']) => string][]
            ).map(([label, value]) => (
              <tr key={label}>
                <th scope='row'>{label}</th>
                {PERIODS.map((p) => (
                  <td key={p.key}>{value(registrants[p.key].summary)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        <table className={style.table}>
          <thead>
            <tr>
              <th scope='col'>Rank</th>
              {PERIODS.map((p) => (
                <th key={p.key} scope='col'>
                  {p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {top.map((r, i) => (
              <tr key={r.name}>
                <th scope='row'>{i + 1}</th>
                <td>
                  {r.name} ({num(r.registrations)})
                </td>
                <td>
                  {recentTop[i]
                    ? `${recentTop[i].name} (${num(recentTop[i].registrations)})`
                    : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>

      <article className={style.article}>
        <H3>Phalaenopsis records by kind</H3>
        <p>
          <em>Phalaenopsis</em> has {num(phalTotal)} records. Kind “hybrid”
          means a grex registered with an unknown parent. Records filed under
          older genus names, such as <em>Doritaenopsis</em>, aren’t counted.
        </p>
        <table className={style.table}>
          <thead>
            <tr>
              <th scope='col'>Kind</th>
              <th scope='col'>Source</th>
              <th scope='col'>Records</th>
              <th scope='col'>Share</th>
              <th scope='col'>Synonyms</th>
            </tr>
          </thead>
          <tbody>
            {phalaenopsis.map((r) => (
              <tr key={`${r.kind}-${r.source}`}>
                <th scope='row'>{r.kind}</th>
                <td>{r.source.toUpperCase()}</td>
                <td>{num(r.records)}</td>
                <td>{pct(r.records, phalTotal)}</td>
                <td>{num(r.synonyms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>

      <article className={style.article}>
        <H3>Complete ancestry trees</H3>
        <p>
          {num(today.completeGenera)} of {num(today.generaWithGrexes)} genera
          with grexes can be drawn as complete trees today. A genus qualifies
          when every grex in it, and every ancestor above, has two known
          parents, all the way back to species.
        </p>
        <p>
          The second and third rows simulate fixes to how the data is built.
          Each adds to the one before; the data itself is unchanged.
        </p>
        <table className={style.table}>
          <thead>
            <tr>
              <th scope='col'>Data</th>
              <th scope='col'>Genera with complete trees</th>
              <th scope='col'>Grexes in them</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope='row'>Today</th>
              <td>{num(today.completeGenera)}</td>
              <td>{num(today.completeGrexes)}</td>
            </tr>
            <tr>
              <th scope='row'>
                + parents from WCVP hybrid formulas (
                {num(withFormulas.wcvpFormulaHybrids)} natural hybrids)
              </th>
              <td>{num(withFormulas.completeGenera)}</td>
              <td>{num(withFormulas.completeGrexes)}</td>
            </tr>
            <tr>
              <th scope='row'>
                + RHS natural hybrids checked against WCVP (
                {num(withRhs.rhsAsSpecies)} as species,{' '}
                {num(withRhs.rhsFormulaHybrids)} given parents)
              </th>
              <td>{num(withRhs.completeGenera)}</td>
              <td>{num(withRhs.completeGrexes)}</td>
            </tr>
          </tbody>
        </table>
        <p>
          Of today’s complete genera, {num(today.singleGrexGenera)} hold a
          single grex. The largest are{' '}
          {today.largest.map((g) => `${g.genus} (${num(g.grexes)})`).join(', ')}
          .
        </p>

        <H3 className={style.subhead}>Big genera, per grex</H3>
        <p>
          In genera with 1,000 grexes or more, one grex with an unknown parent
          rules out the whole genus. This table shows the share of grexes whose
          own ancestry is complete.
        </p>
        <BigGenera today={today} fixed={withRhs} />
      </article>

      <article className={style.article}>
        <H3>Data quality</H3>
        <p>
          Gaps in the build that cut ancestries short, counted from today’s
          data.
        </p>
        <table className={style.table}>
          <thead>
            <tr>
              <th scope='col'>Issue</th>
              <th scope='col'>Records</th>
            </tr>
          </thead>
          <tbody>
            {quality.placeholders.map((p) => (
              <tr key={p.id}>
                <th scope='row'>
                  Records naming the unknown parent “{p.epithet}” (node {p.id},
                  kind {p.kind}) as a parent
                </th>
                <td>{num(p.children)}</td>
              </tr>
            ))}
            <tr>
              <th scope='row'>
                WCVP natural hybrids with no parents (in brackets: those with a
                hybrid formula in WCVP)
              </th>
              <td>
                {num(quality.wcvpNaturalsWithoutParents)} (
                {num(quality.wcvpNaturalsWithFormula)})
              </td>
            </tr>
            <tr>
              <th scope='row'>
                Primary and complex grexes missing a parent link
              </th>
              <td>{num(quality.kindEdgeMismatches)}</td>
            </tr>
            <tr>
              <th scope='row'>
                Records with a character lost in decoding (shown as �) in a name
                or parent name
              </th>
              <td>{num(quality.garbledNames)}</td>
            </tr>
          </tbody>
        </table>

        <p>
          RHS records labelled “natural” that have no parents, by what WCVP
          calls the same name:
        </p>
        <table className={style.table}>
          <thead>
            <tr>
              <th scope='col'>WCVP calls it</th>
              <th scope='col'>Records</th>
              <th scope='col'>Records naming them as a parent</th>
            </tr>
          </thead>
          <tbody>
            {quality.rhsNaturalsWithoutParents.map((r) => (
              <tr key={r.verdict}>
                <th scope='row'>{r.verdict}</th>
                <td>{num(r.records)}</td>
                <td>{num(r.children)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>

      <article className={style.article}>
        <H3>How these are counted</H3>
        <ul>
          <li>
            A registration is an RHS record with a registration date. A
            registrant is the registrant name as written, so spelling variants
            count apart; “O/U”, the registry’s mark for an unknown registrant,
            isn’t counted.
          </li>
          <li>
            A complete tree checks that each parent links to a real record, not
            that it is the right orchid. Synonyms are left out.
          </li>
          <li>
            Matches against WCVP compare names as text, so a name used for two
            different plants can match the wrong one.
          </li>
        </ul>
      </article>
    </>
  );
}
