import { queryOrThrow } from 'lib/storage/pg';
import { capitalize } from 'lib/utils';

export type ParentageData = {
  // Capitalized, as registered.
  genus: string;
  // Every orchid in the genus: those registered and the accepted species in
  // WCVP. Sorted by progeny, most first, then by name.
  names: string[];
  // How many registered hybrids name each orchid as seed or pollen parent,
  // parallel to `names`.
  seed: number[];
  pollen: number[];
};

// Each orchid in the genus with how many hybrids have it as seed or pollen
// parent (core.edge), including the ones never used (0 and 0). Infraspecific
// WCVP taxa only when used, as accepted species are always listed. Orchids
// sharing a name are counted together.
const SQL = `
  SELECT n.epithet e,
    count(e.child_id) FILTER (WHERE e.role = 'seed')::int s,
    count(e.child_id) FILTER (WHERE e.role = 'pollen')::int p
  FROM core.node n
  LEFT JOIN core.edge e ON e.parent_id = n.id
  WHERE n.genus = $1 AND (n.source = 'rhs' OR n.rank = 'Species' OR n.child_count > 0)
  GROUP BY n.epithet
`;

export async function fetchParentage(rawGenus: string): Promise<ParentageData> {
  const genus = capitalize(rawGenus.trim().toLowerCase());
  const rows = (await queryOrThrow(SQL, [genus])) as unknown as {
    e: string;
    s: number;
    p: number;
  }[];

  const byName = new Map<string, { s: number; p: number }>();
  for (const r of rows) byName.set(r.e, { s: Number(r.s), p: Number(r.p) });

  const sorted = Array.from(byName).sort(
    ([a, x], [b, y]) => y.s + y.p - (x.s + x.p) || a.localeCompare(b),
  );

  return {
    genus,
    names: sorted.map(([n]) => n),
    seed: sorted.map(([, c]) => c.s),
    pollen: sorted.map(([, c]) => c.p),
  };
}
