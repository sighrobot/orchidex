import { getDescriptor, isSpecies } from 'components/pills/pills';
import { GENUS_TO_ABBREVIATION } from './abbreviations';
import type { Grex } from './types';

// https://bytes.grubhub.com/disabling-safari-autofill-for-a-single-line-address-input-b83137b5b1c7
export const INPUT_NAME_SUFFIX = '__search__';

export const UNKNOWN_CHAR = String.fromCharCode(65533); // �
export const CROSS_CHAR = '×';

export const normalize = (s = '') =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const abbreviateGenus = ({ genus } = { genus: '' }) =>
  GENUS_TO_ABBREVIATION[genus] || genus;
const abbreviateEpithet = ({ epithet } = { epithet: '' }) => {
  return epithet.replace('Memoria ', 'Mem. ');
};

export const formatName = (grex: Pick<Grex, 'genus' | 'epithet'>) => {
  return {
    long: {
      genus: grex?.genus,
      epithet: grex?.epithet,
      full: `${grex?.genus} ${grex?.epithet}`,
    },
    short: {
      genus: abbreviateGenus(grex),
      epithet: abbreviateEpithet(grex),
      full: `${abbreviateGenus(grex)} ${abbreviateEpithet(grex)}`,
    },
  };
};

export const repairMalformedNaturalHybridEpithet = (
  { epithet } = { epithet: '' }
) => {
  const i = epithet.indexOf(UNKNOWN_CHAR);

  if (i >= 0) {
    const first = epithet[i + 1];

    if (first === ' ') {
      const second = epithet[i + 2];

      if (typeof second === 'string' && second === second.toLowerCase()) {
        return epithet.replace(UNKNOWN_CHAR, '×');
      }
    }
  }

  return epithet;
};

// A grex page's meta description: the orchid and its parents, what it is,
// and where it grows wild or who registered it. Search results cut it off
// near 160 characters.
export const description = (grex: Grex) => {
  const parent = (genus?: string, epithet?: string, kind?: string | null) =>
    genus && epithet && kind !== 'unknown'
      ? formatName({ genus, epithet }).short.full
      : 'unknown';
  const seed = parent(
    grex.seed_parent_genus,
    grex.seed_parent_epithet,
    grex.seed_parent_kind,
  );
  const pollen = parent(
    grex.pollen_parent_genus,
    grex.pollen_parent_epithet,
    grex.pollen_parent_kind,
  );
  const { geographic_area, climate_description, lifeform_description } =
    grex.wcvp ?? {};

  let text = formatName(grex).long.full;
  if (seed !== 'unknown' || pollen !== 'unknown') {
    text += ` (${seed} ${CROSS_CHAR} ${pollen})`;
  }
  text += ` is ${
    isSpecies(grex) ? 'an orchid species' : `${getDescriptor(grex)} orchid`
  }`;
  if (geographic_area) {
    text += ` native to ${geographic_area}`;
  }
  if (isSpecies(grex) && climate_description && lifeform_description) {
    text += `, a ${climate_description} ${lifeform_description}`;
  }
  if (grex.date_of_registration) {
    text += `, registered in ${grex.date_of_registration.slice(0, 4)}`;
    if (grex.registrant_name) text += ` by ${grex.registrant_name}`;
  }
  return text.endsWith('.') ? text : `${text}.`;
};
