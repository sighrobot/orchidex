import {
  NOT_A_BREEDER,
  type BreederLink,
  type BreederNetworkData,
  type BreederNode,
} from 'lib/breederNetwork';
import { queryOrThrow } from 'lib/storage/pg';

// Who used whose plants: for each pair of originators, the crosses one made
// with a plant the other originated, as seed parent and as pollen parent.
// Placeholders (O/U, Unknown, natural hybrids' note) and a breeder's use of
// their own plants are left out. Then each breeder in a link: when they
// registered (median, first, last), how many they originated, and their
// main genus (the one they originated most in).
const NETWORK_SQL = `
  WITH pe AS MATERIALIZED (
    SELECT p.originator_name AS src, c.originator_name AS dst,
      count(*) FILTER (WHERE e.role = 'seed')::int AS seed,
      count(*) FILTER (WHERE e.role = 'pollen')::int AS pollen
    FROM core.edge e
    JOIN core.node c ON c.id = e.child_id
    JOIN core.node p ON p.id = e.parent_id
    WHERE c.source = 'rhs' AND p.source = 'rhs' AND p.kind <> 'unknown'
      AND c.originator_name <> p.originator_name
      AND c.originator_name <> ALL ($1) AND c.originator_name NOT ILIKE '%natural hybrid%'
      AND p.originator_name <> ALL ($1) AND p.originator_name NOT ILIKE '%natural hybrid%'
    GROUP BY 1, 2
  ),
  who AS MATERIALIZED (SELECT src AS name FROM pe UNION SELECT dst FROM pe),
  mine AS MATERIALIZED (
    SELECT n.originator_name AS name, n.genus,
      extract(year FROM n.registered_on)::int AS y
    FROM core.node n JOIN who ON who.name = n.originator_name
    WHERE n.source = 'rhs'
  ),
  st AS (
    SELECT name, count(*)::int AS crosses,
      percentile_disc(0.5) WITHIN GROUP (ORDER BY y) AS y,
      min(y) AS y0, max(y) AS y1
    FROM mine GROUP BY name
  ),
  mg AS (
    SELECT DISTINCT ON (name) name, genus FROM (
      SELECT name, genus, count(*) AS c FROM mine GROUP BY 1, 2
    ) t ORDER BY name, c DESC, genus
  ),
  gs AS (
    SELECT genus, (row_number() OVER (ORDER BY count(*) DESC, genus))::int - 1 AS gi
    FROM mg GROUP BY genus
  ),
  ix AS (
    SELECT name, (row_number() OVER (ORDER BY name))::int - 1 AS ix FROM who
  )
  SELECT
    (SELECT coalesce(json_agg(genus ORDER BY gi), '[]') FROM gs) AS genera,
    (SELECT coalesce(json_agg(json_build_array(
        ix.name, st.y, st.y0, st.y1, st.crosses, gs.gi) ORDER BY ix.ix), '[]')
      FROM ix JOIN st USING (name) JOIN mg USING (name) JOIN gs USING (genus)
    ) AS people,
    (SELECT coalesce(json_agg(json_build_array(a.ix, b.ix, pe.seed, pe.pollen)), '[]')
      FROM pe JOIN ix a ON a.name = pe.src JOIN ix b ON b.name = pe.dst
    ) AS links`;

// Every breeder linked to another, and the links: a couple of megabytes,
// so it's served by /api/breeder-network rather than embedded in the page.
export async function fetchBreederNetwork(): Promise<BreederNetworkData> {
  const [row] = (await queryOrThrow(NETWORK_SQL, [
    NOT_A_BREEDER,
  ])) as unknown as {
    genera: string[];
    people: BreederNode[];
    links: BreederLink[];
  }[];
  return row;
}
