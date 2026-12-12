import Link, { LinkProps } from 'next/link';
import { Grex } from 'lib/types';

type PeopleKind = 'registrant' | 'originator';
type MinGrex = Pick<Grex, 'registrant_name'>;

// A person's page, /people/<name>: one page whether they registered a
// record, originated it, or both.
export const makeHrefPerson = (name: string) =>
  `/people/${encodeURIComponent(name)}`;

export const makeHrefPeople = (grex: MinGrex, kind: PeopleKind) =>
  makeHrefPerson(grex[`${kind}_name`]);

export const LinkPeople = ({
  grex,
  kind,
  ...linkProps
}: Omit<LinkProps, 'href'> & {
  grex: MinGrex;
  kind: PeopleKind;
}) => {
  return (
    <Link {...linkProps} href={makeHrefPeople(grex, kind)} prefetch={false}>
      {grex[`${kind}_name`]}
    </Link>
  );
};
