import React from 'react';
import useSWRInfinite from 'swr/infinite';

import type { RegistrantPage, RegistrantRole } from 'lib/queries/registrant';

const PAGE_SIZE = 100;

const fetcher = (url: string) => fetch(url).then((res) => res.json());

// Someone's records as registrant or originator, newest first, a page at a
// time. `firstPage` is the server-rendered first page of every genus.
export const useRegistrantPages = (
  name: string,
  role: RegistrantRole,
  genus: string | null,
  firstPage?: RegistrantPage,
) => {
  const base = `/api/registrant/${encodeURIComponent(name)}?role=${role}${
    genus ? `&genus=${encodeURIComponent(genus)}` : ''
  }`;

  const { data, size, setSize } = useSWRInfinite<RegistrantPage>(
    (pageIndex, previous: RegistrantPage | null) => {
      if (previous && pageIndex * PAGE_SIZE >= previous.total) return null;
      return `${base}&offset=${pageIndex * PAGE_SIZE}`;
    },
    fetcher,
    {
      fallbackData: !genus && firstPage ? [firstPage] : undefined,
      revalidateFirstPage: false,
      revalidateOnFocus: false,
      revalidateOnMount: !!genus || !firstPage,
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
