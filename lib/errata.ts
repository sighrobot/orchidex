// The errata pages, one per kind of problem, each split into sections by the
// records it covers. The overview at /errata lists them, and each is at
// /errata/<slug>, its sections at #<id>. `label` is the page's name in the
// section strip.

export type ErrataSection = {
  id: string;
  title: string;
  // What its count counts.
  unit: string;
};

export type ErrataPage = {
  slug: string;
  label: string;
  title: string;
  about: string;
  sections: ErrataSection[];
};

const REFS = 'parent references';

export const ERRATA_PAGES: ErrataPage[] = [
  {
    slug: 'ambiguities',
    label: 'Ambiguities',
    title: 'Ambiguities',
    about:
      'Names that mean more than one orchid. Nothing says which is meant, so they are linked to none.',
    sections: [
      {
        id: 'repeated-names',
        title: 'Names registered more than once',
        unit: 'names',
      },
      {
        id: 'ambiguous-species',
        title: 'Species names that mean more than one WCVP taxon',
        unit: 'records',
      },
    ],
  },
  {
    slug: 'mismatches',
    label: 'Mismatches',
    title: 'Mismatches',
    about:
      'Names that mean no orchid in the other records: no registration or WCVP name is written that way.',
    sections: [
      {
        id: 'unknown-parents',
        title: 'Parent names that match no record',
        unit: REFS,
      },
      {
        id: 'unmatched-species',
        title: 'Species names WCVP doesn’t have',
        unit: 'records',
      },
    ],
  },
  {
    slug: 'contradictions',
    label: 'Contradictions',
    title: 'Contradictions',
    about:
      'Records that disagree with WCVP or with each other. Where they do, the parent links they give are left out.',
    sections: [
      {
        id: 'wild-species',
        title: 'Wild species the RHS gives parents',
        unit: REFS,
      },
      {
        id: 'placeholder-parents',
        title: '“Not applicable” parents on species',
        unit: REFS,
      },
      {
        id: 'mutual-parents',
        title: 'Records that name each other as parents',
        unit: REFS,
      },
      {
        id: 'self-parents',
        title: 'Parents that are the record itself',
        unit: REFS,
      },
    ],
  },
  {
    slug: 'incompletions',
    label: 'Incompletions',
    title: 'Incompletions',
    about: 'Records the source gives with something lost or missing.',
    sections: [
      {
        id: 'lost-characters',
        title: 'Records with a lost character',
        unit: 'records',
      },
      {
        id: 'undated-hybrids',
        title: 'Hybrids with no registration date',
        unit: 'records',
      },
    ],
  },
];

export const errataHref = (slug: string, sectionId?: string) =>
  `/errata/${slug}${sectionId ? `#${sectionId}` : ''}`;
