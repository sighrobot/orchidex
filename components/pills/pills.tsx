import { Pill, PillStates } from 'components/pills/pill';
import { Grex, Kind } from 'lib/types';
import styles from './pills.module.scss';

// What an orchid is comes from its `kind` (see lib/types.ts). A grex built in
// the browser has none: a parent known only by name can only be read from its
// spelling, where a Latin epithet starts with a lowercase letter.
export const isSpecies = (grex: Grex): boolean => {
  if (grex.kind) return grex.kind === 'species';
  const first = grex.epithet?.[0];
  return !grex.hypothetical && !!first && first !== first.toUpperCase();
};

export const isNaturalHybrid = (grex: Grex) => grex.kind === 'natural';

export const isPrimary = (grex: Grex) => grex.kind === 'primary';

export const isIntergeneric = (grex: Grex) => !!grex.is_intergeneric;

// The kind a cross of two orchids would have, by the same rules as `kind`:
// primary if it brings together at most two species, so two species, or a
// natural hybrid and one of its own parents (or itself).
export const crossKind = (seed: Grex, pollen: Grex): Kind => {
  const species = [seed, pollen].filter((g) => g.kind === 'species');
  const natural = [seed, pollen].filter((g) => g.kind === 'natural');
  if (species.length === 2) return 'primary';
  if (natural.length === 2 && seed.id === pollen.id) return 'primary';
  if (natural.length === 1 && species.length === 1) {
    const [n] = natural;
    const [s] = species;
    if (s.id === n.seed_parent_id || s.id === n.pollen_parent_id) {
      return 'primary';
    }
  }
  return 'complex';
};

export const orderTerms = (grex) => {
  const terms: PillStates[] = [];

  if (grex.hypothetical) {
    terms.push('hypothetical');
  }

  if (isSpecies(grex)) {
    terms.push('species');
  }

  if (isIntergeneric(grex)) {
    terms.push('intergeneric');
  }

  if (isNaturalHybrid(grex)) {
    terms.push('natural');
  }

  if (isPrimary(grex)) {
    terms.push('primary');
  }

  return terms;
};

export const getDescriptor = (grex) => {
  const terms = orderTerms(grex);
  if (terms.length === 0) {
    return 'a hybrid';
  }

  if (terms[0] === 'species') {
    return 'species';
  }

  return `a${terms.includes('intergeneric') ? 'n' : ''} ${terms.join(
    ' '
  )} hybrid`;
};

export const Pills = ({ grex }) => {
  const pills = orderTerms(grex);

  if (pills.length === 0) {
    return null;
  }

  return (
    <div className={styles.pills}>
      <Pill types={pills} />
    </div>
  );
};
