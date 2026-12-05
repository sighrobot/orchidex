import { IS_REGISTRATION } from 'lib/queries/core';
import { queryOrThrow } from 'lib/storage/pg';

// Figures for the /stats page: who registers, what kinds of record a genus
// holds, and how much of the ancestry graph can be drawn without a gap.
// Every query here is fixed SQL with no input.

const YEARS_RECENT = 5;

// Registrations per registrant, split into these buckets. `max` is
// inclusive; the last bucket has none.
export const REGISTRANT_BUCKETS = [
  { label: '1', max: 1 },
  { label: '2–5', max: 5 },
  { label: '6–10', max: 10 },
  { label: '11–50', max: 50 },
  { label: '51–100', max: 100 },
  { label: '101–500', max: 500 },
  { label: '501–1,000', max: 1000 },
  { label: '1,000+', max: null },
] as const;

export type Period = 'all' | 'recent';

export type RegistrantBucket = {
  label: string;
  registrants: number;
  registrations: number;
};

export type RegistrantSummary = {
  registrants: number;
  registrations: number;
  median: number;
  p90: number;
  p99: number;
  mean: number;
  max: number;
};

export type TopRegistrant = { name: string; registrations: number };

export type RegistrantPeriod = {
  buckets: RegistrantBucket[];
  summary: RegistrantSummary;
  top: TopRegistrant[];
};

export type KindCount = {
  kind: string;
  source: string;
  records: number;
  synonyms: number;
};

export type GenusCount = { genus: string; grexes: number };

export type BigGenus = { genus: string; grexes: number; complete: number };

export type TreeStep = {
  generaWithGrexes: number;
  completeGenera: number;
  completeGrexes: number;
  singleGrexGenera: number;
  largest: GenusCount[];
  big: BigGenus[];
  // Records each simulated fix gave parents to, or made species.
  wcvpFormulaHybrids: number;
  rhsFormulaHybrids: number;
  rhsAsSpecies: number;
};

// `children` = records that name it as a parent. Stored descendant counts
// leave some of these records out, so they aren't used here.
export type Placeholder = {
  id: string;
  epithet: string;
  kind: string;
  children: number;
};

export type NaturalVerdict = {
  verdict: string;
  records: number;
  children: number;
};

export type DataQuality = {
  placeholders: Placeholder[];
  wcvpNaturalsWithoutParents: number;
  wcvpNaturalsWithFormula: number;
  rhsNaturalsWithoutParents: NaturalVerdict[];
  kindEdgeMismatches: number;
  // Records with U+FFFD, the mark of a character lost in decoding, in a name.
  garbledNames: number;
};

export type Stats = {
  asOf: string;
  recentSince: string;
  registrants: Record<Period, RegistrantPeriod>;
  phalaenopsis: KindCount[];
  // Today's data, then each simulated fix added to the one before.
  trees: [TreeStep, TreeStep, TreeStep];
  quality: DataQuality;
};

// --- Registrants ---------------------------------------------------------

// One row per registrant and period. A registrant name is used as written,
// so spelling variants count apart. "O/U" is the registry's mark for an
// unknown registrant, so it isn't counted as one.
const PER_REGISTRANT = `
  WITH reg AS (
    SELECT n.registrant_name AS name,
      n.registered_on >= current_date - interval '${YEARS_RECENT} years' AS recent
    FROM core.node n
    WHERE ${IS_REGISTRATION}
      AND coalesce(n.registrant_name, '') NOT IN ('', 'O/U')
  ), per AS (
    SELECT 'all' AS period, name, count(*)::int AS regs FROM reg GROUP BY name
    UNION ALL
    SELECT 'recent', name, count(*)::int FROM reg WHERE recent GROUP BY name
  )`;

const BUCKET_CASE = `CASE ${REGISTRANT_BUCKETS.map((b, i) =>
  b.max === null ? `ELSE ${i}` : `WHEN regs <= ${b.max} THEN ${i}`,
).join(' ')} END`;

const BUCKETS_SQL = `${PER_REGISTRANT}
  SELECT period, ${BUCKET_CASE} AS bucket,
    count(*)::int AS registrants, sum(regs)::int AS registrations
  FROM per GROUP BY 1, 2`;

const SUMMARY_SQL = `${PER_REGISTRANT}
  SELECT period,
    count(*)::int AS registrants,
    sum(regs)::int AS registrations,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY regs) AS median,
    percentile_cont(0.9) WITHIN GROUP (ORDER BY regs) AS p90,
    percentile_cont(0.99) WITHIN GROUP (ORDER BY regs) AS p99,
    avg(regs)::float AS mean,
    max(regs)::int AS max
  FROM per GROUP BY period`;

const TOP_SQL = `${PER_REGISTRANT}
  SELECT period, name, regs FROM (
    SELECT period, name, regs,
      row_number() OVER (PARTITION BY period ORDER BY regs DESC, name) AS rank
    FROM per
  ) ranked
  WHERE rank <= 10
  ORDER BY period, rank`;

async function fetchRegistrants(): Promise<Record<Period, RegistrantPeriod>> {
  const [buckets, summaries, top] = (await Promise.all([
    queryOrThrow(BUCKETS_SQL),
    queryOrThrow(SUMMARY_SQL),
    queryOrThrow(TOP_SQL),
  ])) as unknown as [
    {
      period: Period;
      bucket: number;
      registrants: number;
      registrations: number;
    }[],
    ({ period: Period } & RegistrantSummary)[],
    { period: Period; name: string; regs: number }[],
  ];

  const period = (p: Period): RegistrantPeriod => {
    const s = summaries.find((r) => r.period === p);
    return {
      buckets: REGISTRANT_BUCKETS.map((b, i) => {
        const row = buckets.find((r) => r.period === p && r.bucket === i);
        return {
          label: b.label,
          registrants: row?.registrants ?? 0,
          registrations: row?.registrations ?? 0,
        };
      }),
      summary: {
        registrants: s?.registrants ?? 0,
        registrations: s?.registrations ?? 0,
        median: Number(s?.median ?? 0),
        p90: Number(s?.p90 ?? 0),
        p99: Number(s?.p99 ?? 0),
        mean: Number(s?.mean ?? 0),
        max: s?.max ?? 0,
      },
      top: top
        .filter((r) => r.period === p)
        .map((r) => ({ name: r.name, registrations: r.regs })),
    };
  };

  return { all: period('all'), recent: period('recent') };
}

// --- Phalaenopsis --------------------------------------------------------

const PHALAENOPSIS_SQL = `
  SELECT kind, source, count(*)::int AS records,
    count(*) FILTER (WHERE is_synonym)::int AS synonyms
  FROM core.node
  WHERE genus = 'Phalaenopsis'
  GROUP BY kind, source
  ORDER BY records DESC`;

// --- Complete ancestry trees ---------------------------------------------
//
// A genus can be drawn as a complete tree when every grex in it, and every
// ancestor above, has both parents linked to real nodes. The registry's
// unknown parent is three nodes in genus 'na', so a link to one of those
// doesn't count. A record that should have parents and lacks one "taints"
// itself and every descendant.
//
// Steps 1 and 2 simulate fixes to the core build, without changing it:
//   1. WCVP natural hybrids get parents from raw.wcvp.hybrid_formula.
//   2. RHS records labelled 'natural' that WCVP lists as species count as
//      species; those matching a WCVP x-name get parents from its formula.

const REAL_PARENTS = `
  real_par AS MATERIALIZED (
    SELECT ed.child_id, bool_or(ed.role = 'seed') AS s, bool_or(ed.role = 'pollen') AS p
    FROM core.edge ed JOIN core.node pn ON pn.id = ed.parent_id
    WHERE pn.genus <> 'na'
    GROUP BY ed.child_id
  )`;

// RHS 'natural' records without parents, the name cleaned of a leading x.
const RHS_NATURALS = `
  r AS MATERIALIZED (
    SELECT n.id, n.genus, lower(n.genus) AS g,
      lower(trim(regexp_replace(regexp_replace(n.epithet, '^(×|x\\s|\\?|�)\\s*', ''), '\\s+', ' ', 'g'))) AS ep
    FROM core.node n LEFT JOIN real_par rp ON rp.child_id = n.id
    WHERE n.source = 'rhs' AND n.kind = 'natural'
      AND NOT (coalesce(rp.s, false) AND coalesce(rp.p, false))
  ),
  w AS MATERIALIZED (
    SELECT lower(genus) AS g, lower(species) AS sp, lower(taxon_name) AS tn,
      taxon_rank, taxon_status, coalesce(species_hybrid, '') AS sh, hybrid_formula
    FROM raw.wcvp
    WHERE family = 'Orchidaceae' AND lower(genus) IN (SELECT DISTINCT g FROM r)
  )`;

const RHS_FIX = `
  ${RHS_NATURALS},
  as_species AS MATERIALIZED (
    SELECT DISTINCT r.id FROM r
    JOIN w ON w.g = r.g AND (w.tn = r.g || ' ' || r.ep
      OR (w.sp = split_part(r.ep, ' ', 1) AND w.taxon_rank = 'Species'))
    WHERE w.sh = '' AND NOT EXISTS (
      SELECT 1 FROM w w2 WHERE w2.g = r.g AND w2.sp = split_part(r.ep, ' ', 1) AND w2.sh <> '')
  ),
  rhs_f AS (
    SELECT DISTINCT ON (r.id) r.id, r.genus, w.hybrid_formula AS f
    FROM r JOIN w ON w.g = r.g AND w.sp = split_part(r.ep, ' ', 1)
      AND w.sh <> '' AND coalesce(w.hybrid_formula, '') <> ''
    WHERE r.id NOT IN (SELECT id FROM as_species)
    ORDER BY r.id, (w.tn = r.g || ' × ' || r.ep) DESC
  )`;

const NO_RHS_FIX = `
  as_species AS (SELECT NULL::text AS id WHERE false),
  rhs_f AS (SELECT NULL::text AS id, NULL::text AS genus, NULL::text AS f WHERE false)`;

// A formula reads like "L. enca-barcenae × L. tactiquensis": an abbreviated
// genus is the hybrid's own. Only two-parent formulas with both names
// matching an accepted WCVP node count; "?" is an unknown parent.
const FORMULA_FIX = `
  fsrc AS (
    SELECT n.id, n.genus, wr.hybrid_formula AS f
    FROM core.node n LEFT JOIN real_par rp ON rp.child_id = n.id
    JOIN raw.wcvp wr ON 'K' || wr.plant_name_id::text = n.id
    WHERE n.source = 'wcvp' AND n.kind = 'natural'
      AND NOT (coalesce(rp.s, false) AND coalesce(rp.p, false))
      AND coalesce(wr.hybrid_formula, '') <> ''
    UNION ALL SELECT id, genus, f FROM rhs_f
  ),
  parsed AS (
    SELECT s.id,
      CASE WHEN trim(u.part) = '' OR trim(u.part) LIKE '?%' THEN NULL
        WHEN trim(u.part) ~ '^[A-Z]\\.?\\s' THEN lower(s.genus || ' ' || regexp_replace(trim(u.part), '^[A-Z]\\.?\\s+', ''))
        ELSE lower(trim(u.part)) END AS full_name
    FROM fsrc s, unnest(string_to_array(s.f, ' × ')) AS u(part)
  ),
  knames AS MATERIALIZED (
    SELECT DISTINCT ON (lower(genus || ' ' || epithet)) lower(genus || ' ' || epithet) AS nm, id
    FROM core.node WHERE source = 'wcvp' AND NOT coalesce(is_synonym, false)
    ORDER BY lower(genus || ' ' || epithet), id
  ),
  fedge AS MATERIALIZED (
    SELECT p.id AS child_id, k.id AS parent_id
    FROM parsed p JOIN knames k ON k.nm = p.full_name
    WHERE p.id IN (SELECT id FROM parsed GROUP BY id HAVING count(*) = 2)
  ),
  fchild AS MATERIALIZED (
    SELECT child_id FROM fedge GROUP BY child_id HAVING count(*) = 2
  )`;

const NO_FORMULA_FIX = `
  fedge AS (SELECT NULL::text AS child_id, NULL::text AS parent_id WHERE false),
  fchild AS (SELECT NULL::text AS child_id WHERE false)`;

const treeSql = (step: 0 | 1 | 2) => `
  WITH RECURSIVE ${REAL_PARENTS},
  ${step >= 2 ? RHS_FIX : NO_RHS_FIX},
  ${step >= 1 ? FORMULA_FIX : NO_FORMULA_FIX},
  all_edge AS (
    SELECT child_id, parent_id FROM core.edge
    UNION ALL
    SELECT child_id, parent_id FROM fedge WHERE child_id IN (SELECT child_id FROM fchild)
  ),
  bad AS MATERIALIZED (
    SELECT n.id FROM core.node n LEFT JOIN real_par rp ON rp.child_id = n.id
    WHERE n.genus = 'na'
      OR (n.kind <> 'species'
        AND NOT (coalesce(rp.s, false) AND coalesce(rp.p, false))
        AND n.id NOT IN (SELECT child_id FROM fchild)
        AND n.id NOT IN (SELECT id FROM as_species))
  ),
  tainted AS (
    SELECT id FROM bad
    UNION
    SELECT e.child_id FROM all_edge e JOIN tainted t ON e.parent_id = t.id
  ),
  g AS (
    SELECT n.genus,
      count(*) FILTER (WHERE n.kind IN ('primary', 'complex', 'hybrid'))::int AS grexes,
      count(t.id) FILTER (WHERE n.kind IN ('primary', 'complex', 'hybrid'))::int AS tainted_grexes,
      count(t.id)::int AS tainted
    FROM core.node n LEFT JOIN tainted t ON t.id = n.id
    WHERE n.genus <> 'na' AND NOT coalesce(n.is_synonym, false)
    GROUP BY n.genus
  )
  SELECT json_build_object(
    'generaWithGrexes', count(*) FILTER (WHERE grexes > 0),
    'completeGenera', count(*) FILTER (WHERE grexes > 0 AND tainted = 0),
    'completeGrexes', coalesce(sum(grexes) FILTER (WHERE grexes > 0 AND tainted = 0), 0),
    'singleGrexGenera', count(*) FILTER (WHERE grexes = 1 AND tainted = 0),
    'largest', (SELECT coalesce(json_agg(t), '[]') FROM (
      SELECT genus, grexes FROM g WHERE grexes > 0 AND tainted = 0
      ORDER BY grexes DESC, genus LIMIT 10) t),
    'big', (SELECT coalesce(json_agg(t), '[]') FROM (
      SELECT genus, grexes, grexes - tainted_grexes AS complete FROM g
      WHERE grexes >= 1000 ORDER BY genus) t),
    'wcvpFormulaHybrids', (SELECT count(*) FROM fchild WHERE child_id LIKE 'K%'),
    'rhsFormulaHybrids', (SELECT count(*) FROM fchild WHERE child_id NOT LIKE 'K%'),
    'rhsAsSpecies', (SELECT count(*) FROM as_species)
  ) AS result
  FROM g`;

async function fetchTreeStep(step: 0 | 1 | 2): Promise<TreeStep> {
  const [row] = (await queryOrThrow(treeSql(step))) as unknown as {
    result: TreeStep;
  }[];
  return row.result;
}

// --- Data quality --------------------------------------------------------

const PLACEHOLDERS_SQL = `
  SELECT n.id, n.epithet, n.kind,
    (SELECT count(*)::int FROM core.edge e WHERE e.parent_id = n.id) AS children
  FROM core.node n WHERE n.genus = 'na' ORDER BY children DESC`;

const QUALITY_COUNTS_SQL = `
  WITH ${REAL_PARENTS},
  wn AS (
    SELECT n.id, coalesce(w.hybrid_formula, '') <> '' AS has_formula
    FROM core.node n LEFT JOIN real_par rp ON rp.child_id = n.id
    LEFT JOIN raw.wcvp w ON 'K' || w.plant_name_id::text = n.id
    WHERE n.source = 'wcvp' AND n.kind = 'natural'
      AND NOT (coalesce(rp.s, false) AND coalesce(rp.p, false))
  )
  SELECT
    (SELECT count(*)::int FROM wn) AS wcvp_without_parents,
    (SELECT count(*)::int FROM wn WHERE has_formula) AS wcvp_with_formula,
    (SELECT count(*)::int FROM core.node n LEFT JOIN real_par rp ON rp.child_id = n.id
      WHERE n.kind IN ('primary', 'complex')
        AND NOT (coalesce(rp.s, false) AND coalesce(rp.p, false))) AS kind_edge_mismatches,
    (SELECT count(*)::int FROM core.node
      WHERE concat_ws(' ', genus, epithet, seed_parent_genus, seed_parent_epithet,
        pollen_parent_genus, pollen_parent_epithet) LIKE '%' || chr(65533) || '%') AS garbled_names`;

// What WCVP calls each RHS 'natural' record that has no parents: the whole
// name first, else the species part before any variety or note.
const NATURALS_SQL = `
  WITH ${REAL_PARENTS}, ${RHS_NATURALS},
  exact AS (
    SELECT DISTINCT ON (r.id) r.id, w.taxon_status, w.sh
    FROM r JOIN w ON w.g = r.g AND w.tn = r.g || ' ' || r.ep
    ORDER BY r.id, (w.taxon_status = 'Accepted') DESC
  ),
  sp AS (
    SELECT DISTINCT ON (r.id) r.id, w.taxon_status, w.sh
    FROM r JOIN w ON w.g = r.g AND w.sp = split_part(r.ep, ' ', 1) AND w.taxon_rank = 'Species'
    ORDER BY r.id, (w.sh <> '') DESC, (w.taxon_status = 'Accepted') DESC
  )
  SELECT
    CASE
      WHEN sp.sh <> '' AND sp.taxon_status = 'Artificial Hybrid'
        THEN 'A WCVP × name that WCVP lists as an artificial hybrid'
      WHEN sp.sh <> '' THEN 'A WCVP natural hybrid'
      WHEN e.id IS NOT NULL OR sp.id IS NOT NULL THEN 'A species, variety or old species name'
      ELSE 'No WCVP match'
    END AS verdict,
    count(*)::int AS records,
    coalesce(sum((SELECT count(*) FROM core.edge ed WHERE ed.parent_id = r.id)), 0)::int AS children
  FROM r LEFT JOIN exact e ON e.id = r.id LEFT JOIN sp ON sp.id = r.id
  GROUP BY 1
  ORDER BY records DESC`;

async function fetchQuality(): Promise<DataQuality> {
  const [placeholders, [counts], naturals] = (await Promise.all([
    queryOrThrow(PLACEHOLDERS_SQL),
    queryOrThrow(QUALITY_COUNTS_SQL),
    queryOrThrow(NATURALS_SQL),
  ])) as unknown as [
    Placeholder[],
    {
      wcvp_without_parents: number;
      wcvp_with_formula: number;
      kind_edge_mismatches: number;
      garbled_names: number;
    }[],
    NaturalVerdict[],
  ];

  return {
    placeholders,
    wcvpNaturalsWithoutParents: counts.wcvp_without_parents,
    wcvpNaturalsWithFormula: counts.wcvp_with_formula,
    rhsNaturalsWithoutParents: naturals,
    kindEdgeMismatches: counts.kind_edge_mismatches,
    garbledNames: counts.garbled_names,
  };
}

// --- All of it -----------------------------------------------------------

export async function fetchStats(): Promise<Stats> {
  const [registrants, phalaenopsis, step0, step1, step2, quality, [dates]] =
    await Promise.all([
      fetchRegistrants(),
      queryOrThrow(PHALAENOPSIS_SQL) as unknown as Promise<KindCount[]>,
      fetchTreeStep(0),
      fetchTreeStep(1),
      fetchTreeStep(2),
      fetchQuality(),
      queryOrThrow(`
        SELECT to_char(current_date, 'YYYY-MM-DD') AS as_of,
          to_char(current_date - interval '${YEARS_RECENT} years', 'YYYY-MM-DD') AS since
      `) as unknown as Promise<{ as_of: string; since: string }[]>,
    ]);

  return {
    asOf: dates.as_of,
    recentSince: dates.since,
    registrants,
    phalaenopsis,
    trees: [step0, step1, step2],
    quality,
  };
}
