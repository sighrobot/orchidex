import { query } from 'lib/storage/pg';
import { Grex } from 'lib/types';

import { GREX_COLUMNS, GREX_JOINS } from './core';

export const queryRegistrant = (name: string): Promise<Grex[]> => {
  if (!name) return Promise.resolve([]);

  return query(
    `SELECT ${GREX_COLUMNS}
     FROM core.node n ${GREX_JOINS}
     WHERE n.source = 'rhs' AND (n.registrant_name = $1 OR n.originator_name = $1)
     ORDER BY n.registered_on DESC NULLS LAST`,
    [name],
  );
};
