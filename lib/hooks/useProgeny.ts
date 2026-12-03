import { Grex } from 'lib/types';
import React from 'react';
import useSWR from 'swr';
import useSWRInfinite from 'swr/infinite';

const PAGE_SIZE = 100;

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export type GrexWithGen = Grex & {
  generations: number[];
  // How many hybrids list this one as a parent.
  first_order_progeny_count?: number;
};

type ProgenyPage = { results: GrexWithGen[]; total: number };

// The descendants in any of `gens` (children are 1), up to the deepest of
// them, sorted on the server and loaded a page at a time.
export const useProgenyAll = (
  grex: Grex,
  {
    gens,
    sortBy,
    direction,
  }: { gens: number[]; sortBy: string; direction: string }
) => {
  const sorted = [...gens].sort((a, b) => a - b);
  const level = sorted[sorted.length - 1] ?? 1;
  const base = `/api/progeny/${grex.id}/by-progeny/${level}?gens=${sorted.join(',')}&sortBy=${sortBy}&direction=${direction}`;

  const { data, size, setSize } = useSWRInfinite<ProgenyPage>(
    (pageIndex, previous: ProgenyPage | null) => {
      if (previous && pageIndex * PAGE_SIZE >= previous.total) return null;
      return `${base}&limit=${PAGE_SIZE}&offset=${pageIndex * PAGE_SIZE}`;
    },
    fetcher,
    { revalidateFirstPage: false, revalidateOnFocus: false }
  );

  const items = React.useMemo(
    () => data?.flatMap((page) => page.results) ?? [],
    [data]
  );
  const total = data?.[0]?.total ?? 0;

  return {
    isLoading: !data,
    isLoadingMore: !!data && size > data.length,
    items,
    total,
    loadMore: () => setSize(size + 1),
  };
};

export const useProgenyDepth = (grex: Grex) => {
  let url = `/api/progeny/${grex.id}/depth`;

  const { data } = useSWR<[{ deepest_generation: number }]>(url, fetcher);

  const deepest = data?.[0]?.deepest_generation;

  return { isLoading: !data, data: deepest ? deepest - 1 : 1 };
};
