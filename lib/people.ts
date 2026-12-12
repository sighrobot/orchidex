import type { Grex } from 'lib/types';

// Types and constants for /people, shared by its queries and its components
// (which can't import the queries: they reach the database).

// A person is a name RHS gives as a record's registrant or originator. The
// /people page puts both roles together: each record of theirs has one of
// three roles, from the two names.
//
//   both        they originated it and registered it (RHS leaves the
//               originator blank when it is the registrant)
//   originated  they originated it and someone else registered it
//   registered  they registered someone else's cross
export type PersonRole = 'both' | 'originated' | 'registered';
export const PERSON_ROLES: PersonRole[] = ['both', 'originated', 'registered'];

export const PEOPLE_PAGE_SIZE = 100;

// RHS's placeholders, never a person: originator unknown, and the
// registrant it gives a natural hybrid.
export const UNKNOWN_ORIGINATOR = 'O/U';

export type Count<K extends string> = { [key in K]: string } & { c: number };

export type PersonSummary = {
  total: number;
  roles: Record<PersonRole, number>;
  num_genera: number;
  first_year: number | null;
  last_year: number | null;
  primary: number;
  intergeneric: number;
  // Most first.
  genera: Count<'genus'>[];
  kinds: Count<'kind'>[];
  // Records per registration year, per role, and per genus.
  years: { year: number; role: PersonRole; c: number }[];
  genus_years: { year: number; genus: string; c: number }[];
};

export type PersonSort = 'newest' | 'oldest' | 'name' | 'descendants';
export const PERSON_SORTS: PersonSort[] = [
  'newest',
  'oldest',
  'name',
  'descendants',
];

export type PersonFilters = {
  role?: PersonRole | null;
  genus?: string | null;
  // A Kind, or 'intergeneric'.
  kind?: string | null;
  sort?: PersonSort | null;
  offset?: number;
};

export type PersonGrex = Grex & {
  descendant_count: number | null;
  role: PersonRole;
};
export type PersonPage = { results: PersonGrex[]; total: number };

export type PersonSection =
  | 'network'
  | 'legacy'
  | 'lines'
  | 'complexity'
  | 'changes';

export type PersonCount = { name: string; c: number };

export type PersonNetwork = {
  // Who registered the person's crosses, and whose crosses they registered.
  registered_by: PersonCount[];
  registered_for: PersonCount[];
  // Their records whose originator RHS doesn't know.
  unknown_originator: number;
  // Breeders whose crosses have a parent of theirs (with how many such
  // crosses), and breeders whose crosses they used as parents (with how many
  // of their records used one).
  built_on_by: PersonCount[];
  built_on: PersonCount[];
  // Of their records' parents: how many are species, and how many records
  // used one.
  species_parents: number;
  records_with_species_parent: number;
};

export type PersonLegacy = {
  // Their records with any child, and children in all (theirs or not).
  with_children: number;
  children: number;
  // Hybrids descended from their records that aren't theirs, and the most
  // generations below any one record.
  descendants: number;
  generations: number | null;
  // Their records with the most descendants.
  top: (Grex & { descendant_count: number; child_count: number })[];
};

export type LineGrex = Pick<
  Grex,
  'id' | 'genus' | 'epithet' | 'date_of_registration'
>;

export type PersonLines = {
  // Their records with a parent that is also theirs.
  self_built: number;
  // Their longest lines: each a chain of their records, every one a parent
  // of the next, oldest first.
  lines: LineGrex[][];
};

export type PersonComplexity = {
  // How many of their registrations have each pedigree depth (generations
  // back to the species), and the same share for every registration.
  depths: { depth: number; c: number; all: number }[];
  median: number | null;
  registry_median: number | null;
};

export type PersonChange = {
  at: string;
  kind: 'new' | 'changed';
  record: Pick<Grex, 'id' | 'genus' | 'epithet'>;
  // For a change: each field RHS changed, old and new.
  fields: { field: string; old: string | null; new: string | null }[];
};
