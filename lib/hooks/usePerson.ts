import React from 'react';
import useSWR from 'swr';
import useSWRInfinite from 'swr/infinite';

import {
  PEOPLE_PAGE_SIZE,
  PersonChange,
  PersonComplexity,
  PersonFilters,
  PersonLegacy,
  PersonLines,
  PersonNetwork,
  PersonPage,
  PersonSection,
} from 'lib/people';

const fetcher = (url: string) =>
  fetch(url).then((res) => {
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  });

const base = (name: string) => `/api/people/${encodeURIComponent(name)}`;

// Someone's records, filtered and sorted, a page at a time. `firstPage` is
// the server-rendered first page with no filters, newest first.
export const usePersonPages = (
  name: string,
  { role, genus, kind, sort }: Omit<PersonFilters, 'offset'>,
  firstPage?: PersonPage,
) => {
  const query = new URLSearchParams();
  if (role) query.set('role', role);
  if (genus) query.set('genus', genus);
  if (kind) query.set('kind', kind);
  if (sort && sort !== 'newest') query.set('sort', sort);
  const isDefault = query.size === 0;

  const { data, size, setSize } = useSWRInfinite<PersonPage>(
    (pageIndex, previous: PersonPage | null) => {
      if (previous && pageIndex * PEOPLE_PAGE_SIZE >= previous.total)
        return null;
      query.set('offset', String(pageIndex * PEOPLE_PAGE_SIZE));
      return `${base(name)}?${query}`;
    },
    fetcher,
    {
      fallbackData: isDefault && firstPage ? [firstPage] : undefined,
      revalidateFirstPage: false,
      revalidateOnFocus: false,
      revalidateOnMount: !isDefault || !firstPage,
    },
  );

  const items = React.useMemo(
    () => data?.flatMap((page) => page.results) ?? [],
    [data],
  );

  return {
    isLoading: !data,
    isLoadingMore: !!data && size > data.length,
    items,
    total: data?.[0]?.total ?? 0,
    loadMore: () => setSize(size + 1),
  };
};

type Sections = {
  network: PersonNetwork;
  legacy: PersonLegacy;
  lines: PersonLines;
  complexity: PersonComplexity;
  changes: PersonChange[];
};

// One of the sections that load after the page.
export const usePersonSection = <S extends PersonSection>(
  name: string,
  section: S,
) => {
  const { data, error, isLoading } = useSWR<Sections[S]>(
    `${base(name)}/${section}`,
    fetcher,
    { revalidateOnFocus: false },
  );
  return { data, error, isLoading };
};
