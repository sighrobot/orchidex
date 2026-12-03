import { Grex } from 'lib/types';
import useSWR from 'swr';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export type GrexWithGen = Grex & {
  generations: number[];
  // How many hybrids list this one as a parent.
  first_order_progeny_count?: number;
};

// The descendants in any of `gens` (children are 1), up to the deepest of
// them. `total` counts them all; `data` holds at most the API's first 10,000.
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
  const url = `/api/progeny/${grex.id}/by-progeny/${level}?gens=${sorted.join(',')}&sortBy=${sortBy}&direction=${direction}`;

  const { data } = useSWR<{ results: GrexWithGen[]; total: number }>(
    url,
    fetcher
  );

  return { isLoading: !data, data: data?.results, total: data?.total ?? 0 };
};

export const useProgenyDepth = (grex: Grex) => {
  let url = `/api/progeny/${grex.id}/depth`;

  const { data } = useSWR<[{ deepest_generation: number }]>(url, fetcher);

  const deepest = data?.[0]?.deepest_generation;

  return { isLoading: !data, data: deepest ? deepest - 1 : 1 };
};
