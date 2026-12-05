// IDEAS

// This is the only Dendrobium registered by Yip Sow Yen
// This is the only hybrid registered by Yip Sow Yen
// This is the only primary hybrid registered by Yip Sow Yen
// This is the only intergeneric primary hybrid registered by Yip Sow Yen

// This is the only registered hybrid of <seed parent>...
// This is the only registered hybrid of <pollen parent>...
// This is the only registered primary hybrid of <seed parent>...
// This is the only registered primary hybrid of <pollen parent>...
// This is the only registered integeneric primary hybrid of <seed parent>...
// This is the only registered integeneric primary hybrid of <pollen parent>...

// This was the only registered hybrid of <year>

import { IS_REGISTRATION } from './queries/core';
import { Grex, Stat } from './types';
import { capitalize } from './utils';

// `grex` comes from the request body, so every value taken from it is a
// query parameter. Each query names the values it uses, in $1, $2… order.
type StatValue = 'registrant' | 'genus' | 'year';

export const getStatQuery = ({
  stat,
  grex,
}: {
  stat: Stat;
  grex: Grex;
}): { sql: string; values: string[] } | null => {
  const found = statSql(stat);
  if (!found) return null;

  const value: Record<StatValue, string> = {
    registrant: String(grex?.registrant_name ?? ''),
    genus: String(grex?.genus ?? ''),
    year: String(grex?.date_of_registration ?? '').slice(0, 4),
  };
  const [sql, uses] = found;
  return { sql, values: uses.map((u) => value[u]) };
};

// The registrants (or originators) of the seed (or pollen) parents of the
// hybrids someone registered or originated, most frequent first. Parents
// are the nodes core.edge resolved, so a homonym isn't counted twice.
const parentPeople = (role: 'seed' | 'pollen', who: 'registrant_name' | 'originator_name') => `
  SELECT p.${who} r2, count(*)::int c
  FROM core.node n
  JOIN core.edge e ON e.child_id = n.id AND e.role = '${role}'
  JOIN core.node p ON p.id = e.parent_id
  WHERE n.source = 'rhs' AND (n.registrant_name = $1 OR n.originator_name = $1)
    AND coalesce(p.${who}, '') <> ''
    AND p.${who} NOT LIKE 'This is a natural hybrid%'
  GROUP BY r2 ORDER BY c DESC, r2 LIMIT 5`;

const statSql = (stat: Stat): [string, StatValue[]] | null => {
  switch (stat) {
    // The share of someone's registrations in this genus.
    case 'registrant_genus_pct':
      return [`
        SELECT count(*) FILTER (WHERE n.genus = $2)::float / nullif(count(*), 0) AS pct
        FROM core.node n
        WHERE ${IS_REGISTRATION} AND n.registrant_name = $1
      `, ['registrant', 'genus']];
    case 'seed_parent_registrants':
      return [parentPeople('seed', 'registrant_name'), ['registrant']];
    case 'pollen_parent_registrants':
      return [parentPeople('pollen', 'registrant_name'), ['registrant']];
    case 'seed_parent_originators':
      return [parentPeople('seed', 'originator_name'), ['registrant']];
    case 'pollen_parent_originators':
      return [parentPeople('pollen', 'originator_name'), ['registrant']];
    // The share of a year's registrations in this genus.
    case 'year_genus_pct':
      return [`
        SELECT count(*) FILTER (WHERE n.genus = $1)::float / nullif(count(*), 0) AS pct
        FROM core.node n
        WHERE ${IS_REGISTRATION} AND to_char(n.registered_on, 'YYYY') = $2
      `, ['genus', 'year']];
    default:
      return null;
  }
};

export const getStatTitle = ({ stat }: { stat: Stat }) => {
  switch (stat) {
    case 'registrant_genus_pct':
      return 'Genus by Registrant';
    case 'seed_parent_registrants':
      return 'Top Seed Parent Registrants';
    case 'pollen_parent_registrants':
      return 'Top Pollen Parent Registrants';
    case 'seed_parent_originators':
      return 'Top Seed Parent Originators';
    case 'pollen_parent_originators':
      return 'Top Pollen Parent Originators';
    case 'year_genus_pct':
      return 'Genus By Year';
    default:
      return stat;
  }
};

export const getStatText = ({
  stat,
  grex,
  value,
}: {
  stat: Stat;
  grex: Grex;
  value: number;
}) => {
  switch (stat) {
    case 'registrant_genus_pct': {
      const isLow = value < 0.01;
      return `${
        isLow ? 'Less than 1' : Math.round(value * 100)
      }% of hybrids registered by ${grex.registrant_name} are ${grex.genus}.`;
    }
    case 'year_genus_pct': {
      const thisYear = new Date().getFullYear().toString();
      const year = grex.date_of_registration?.slice(0, 4);
      const isLow = value < 0.01;

      const segments = [
        isLow ? 'less than 1%' : `${Math.round(value * 100)}%`,
        'of all hybrids registered in',
        year,
        'are',
        `${grex.genus}.`,
      ];

      if (year === thisYear) {
        segments.unshift('To date, ');
      }

      segments[0] = capitalize(segments[0]);

      return segments.join(' ');
    }
    default:
      return '';
  }
};
