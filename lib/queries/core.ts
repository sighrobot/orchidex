// Orchidex reads the `core` schema: one row per orchid in `core.node` (WCVP
// species, ids like K36003, and RHS registrations, ids like 52218), parent
// links in `core.edge`, and every name either source uses in `core.names`.
//
// GREX_COLUMNS and GREX_JOINS turn a `core.node` row, aliased `n`, into the
// `Grex` shape the UI uses, so pages and components don't change:
//
//   SELECT ${GREX_COLUMNS} FROM core.node n ${GREX_JOINS} WHERE ...
//
// Text the UI expects as '' when missing is coalesced to ''. Registration dates
// come back as 'YYYY-MM-DD'. Parents are the record's own text, or, for a WCVP
// species with no RHS record of its own (some natural hybrids), the names of
// the parents `core.edge` resolved. A parent id and kind are the resolved
// parent node's. `kind` and `is_intergeneric` say what the orchid is: the
// badges, filters and counts all read them.
export const GREX_COLUMNS = `
  n.id,
  n.genus,
  n.epithet,
  n.kind,
  n.is_intergeneric,
  coalesce(n.registrant_name, '') AS registrant_name,
  coalesce(n.originator_name, '') AS originator_name,
  coalesce(to_char(n.registered_on, 'YYYY-MM-DD'), '') AS date_of_registration,
  coalesce(n.seed_parent_genus, sp.genus, '') AS seed_parent_genus,
  coalesce(n.seed_parent_epithet, sp.epithet, '') AS seed_parent_epithet,
  coalesce(n.pollen_parent_genus, pp.genus, '') AS pollen_parent_genus,
  coalesce(n.pollen_parent_epithet, pp.epithet, '') AS pollen_parent_epithet,
  sp.id AS seed_parent_id,
  pp.id AS pollen_parent_id,
  sp.kind AS seed_parent_kind,
  pp.kind AS pollen_parent_kind,
  n.ipni_id,
  n.descendant_depth,
  CASE WHEN n.source = 'rhs' THEN n.id ELSE (
    SELECT min(k.source_id) FROM core.names k WHERE k.node_id = n.id AND k.source = 'rhs'
  ) END AS rhs_id`;

// WCVP's details as one object, for a page's own lookup of a node: null
// for RHS nodes.
export const WCVP_DETAILS = `
  CASE WHEN n.source = 'wcvp' THEN json_build_object(
    'plant_name_id', substr(n.id, 2),
    'lifeform_description', n.lifeform_description,
    'climate_description', n.climate_description,
    'geographic_area', n.geographic_area,
    'primary_author', n.primary_author,
    'first_published', n.first_published
  ) END AS wcvp`;

const parent = (role: 'seed' | 'pollen', alias: string) => `
  LEFT JOIN LATERAL (
    SELECT p.id, p.genus, p.epithet, p.kind
    FROM core.edge e JOIN core.node p ON p.id = e.parent_id
    WHERE e.child_id = n.id AND e.role = '${role}'
    ORDER BY p.id
    LIMIT 1
  ) ${alias} ON true`;

export const GREX_JOINS = `${parent('seed', 'sp')}${parent('pollen', 'pp')}`;

// A registration: an RHS record with a registration date. The registration
// counts, lists and charts count these, as they counted rows of public.rhs.
export const IS_REGISTRATION = `n.source = 'rhs' AND n.registered_on IS NOT NULL`;
