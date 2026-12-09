import { Name } from 'components/grex/name';
import { Grex } from 'lib/types';
import { isSpecies } from 'components/pills/pills';

import styles from './style.module.scss';

type ParentageProps = {
  grex?: Grex;
  seedParent?: Grex;
  pollenParent?: Grex;
  hideLink?: boolean;
  contextGrex?: Grex;
};

export const Parentage = ({
  grex,
  seedParent,
  pollenParent,
  hideLink,
  contextGrex,
}: ParentageProps) => {
  if (!grex || isSpecies(grex)) {
    return null;
  }

  const {
    seed_parent_id,
    seed_parent_genus,
    seed_parent_epithet,
    pollen_parent_id,
    pollen_parent_genus,
    pollen_parent_epithet,
    seed_parent_kind,
    pollen_parent_kind,
  } = grex;

  const seed = {
    id: seed_parent_id,
    genus: seed_parent_genus ?? '',
    epithet: seed_parent_epithet ?? '',
    kind: seed_parent_kind,
    ...seedParent,
  };
  const pollen = {
    id: pollen_parent_id,
    genus: pollen_parent_genus ?? '',
    epithet: pollen_parent_epithet ?? '',
    kind: pollen_parent_kind,
    ...pollenParent,
  };

  // Only a parent core resolved to a node (it has an id) is linked. Linking by
  // name would guess: a name RHS registered twice, or one RHS wrote in the
  // wrong genus (Phalaenopsis Fred's Goldmine's 'Paphiopedilum Taida
  // Lawrance'), would land on a plant that isn't the parent.
  return (
    <span className={styles.parentage}>
      {/* Each parent is its own span (the × stays with the first) so layouts
          can keep a parent together and wrap after the ×. */}
      <span>
        {seed_parent_genus && seed_parent_epithet ? (
          <Name
            abbreviate
            link={
              !hideLink &&
              !!seed.id &&
              contextGrex?.epithet !== seed_parent_epithet
            }
            grex={seed}
          />
        ) : (
          '?'
        )}
        {/* Non-breaking, so the × never ends up alone on a line. */}
        &nbsp;&times;
      </span>{' '}
      <span>
        {pollen_parent_genus && pollen_parent_epithet ? (
          <Name
            abbreviate
            link={
              !hideLink &&
              !!pollen.id &&
              contextGrex?.epithet !== pollen_parent_epithet
            }
            grex={pollen}
          />
        ) : (
          '?'
        )}
      </span>
    </span>
  );
};
