import type { CSSProperties } from 'react';

export type BaseProps = {
  className?: string;
  style?: CSSProperties;
};

// What an orchid is, from core.node:
//   species  a wild species
//   natural  a natural hybrid
//   primary  a grex of two species (or a natural hybrid and one of its parents)
//   complex  a grex with any other hybrid parent
//   hybrid   a grex with an unknown parent: primary or complex, nothing says which
export type Kind = 'species' | 'natural' | 'primary' | 'complex' | 'hybrid';

export type Grex = {
  id: string;
  genus: string;
  epithet: string;
  // Missing on a grex built in the browser (a hypothetical cross, or a parent
  // known only by name): see isSpecies.
  kind?: Kind | null;
  is_intergeneric?: boolean;
  // The resolved parents' kinds; null for a parent that isn't a node.
  seed_parent_kind?: Kind | null;
  pollen_parent_kind?: Kind | null;
  originator_name: string;
  registrant_name: string;
  date_of_registration: string;
  seed_parent_genus?: string;
  seed_parent_epithet?: string;
  pollen_parent_genus?: string;
  pollen_parent_epithet?: string;
  seed_parent_id?: string;
  pollen_parent_id?: string;
  ipni_id?: string;
  // The RHS registration's id: the node's own for an RHS node, the linked
  // record's for a WCVP species RHS also lists, else null.
  rhs_id?: string | null;
  // How many generations of descendants it has (children are 1); null if its
  // pedigree has a cycle.
  descendant_depth?: number | null;
  // In search results: the other name it was found by, when the name it goes
  // by doesn't match. is_synonym only for a name WCVP calls a synonym.
  matched_name?: { genus: string; epithet: string; is_synonym: boolean } | null;
  // WCVP's details, on a species page's own lookup of a WCVP node.
  wcvp?: WcvpDetails | null;
  hypothetical?: boolean;
};

export type Stat =
  | 'registrant_genus_pct'
  | 'seed_parent_registrants'
  | 'pollen_parent_registrants'
  | 'seed_parent_originators'
  | 'pollen_parent_originators'
  | 'year_genus_pct';

// What a WCVP species page shows beyond its name: from core.node.
export type WcvpDetails = {
  plant_name_id: string;
  lifeform_description: string | null;
  climate_description: string | null;
  geographic_area: string | null;
  primary_author: string | null;
  first_published: string | null;
};
