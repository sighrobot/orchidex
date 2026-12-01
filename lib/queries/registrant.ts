import { ID_FIELDS, SEARCH_FIELDS } from 'lib/constants';
import { query } from 'lib/storage/pg';
import { Grex } from 'lib/types';

export const queryRegistrant = (name: string): Promise<Grex[]> => {
  if (!name) return Promise.resolve([]);

  return query(
    `SELECT ${ID_FIELDS.join(', ')}, ${SEARCH_FIELDS.join(', ')} FROM rhs WHERE epithet != '' AND (registrant_name = $1 OR originator_name = $1) ORDER BY date_of_registration DESC`,
    [name]
  );
};
