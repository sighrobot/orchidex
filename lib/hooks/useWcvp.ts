import { isSpecies } from 'components/pills/pills';
import { Grex } from 'lib/types';
import useSWR from 'swr';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

// WCVP's details for a species page. Only WCVP nodes (ids K…) have any.
export const useWcvp = (grex: Grex) => {
  const url = `/api/wcvp?id=${encodeURIComponent(grex.id)}`;

  const { data = [], isLoading } = useSWR(url, (url) =>
    grex.id.startsWith('K') && isSpecies(grex) ? fetcher(url) : [],
  );

  return { data, loading: isLoading };
};
