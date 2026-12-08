'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Check, ChevronsUpDown, Loader2, Search, X } from 'lucide-react';
import useSWR from 'swr';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { capitalize } from 'lib/utils';

import style from './style.module.scss';

export type Genus = {
  // Name, as registered.
  g: string;
  // Registered orchids.
  c: number;
  // RHS abbreviation, if it has one.
  a: string | null;
};

// Results shown at once; type to narrow the rest.
const MAX_RESULTS = 60;

const fmt = new Intl.NumberFormat('en-US');

const fetchGenera = (url: string): Promise<Genus[]> =>
  fetch(url).then((r) => r.json());

// Genera matching `q`: those whose name or abbreviation starts with it, then
// those containing it, each most-registered first (the order `genera` is
// already in). Without a query, the current genus and then the most
// registered.
function search(genera: Genus[], q: string, current: string) {
  const query = q.trim().toLowerCase().replace(/\.$/, '');
  if (!query) {
    const here = genera.find((genus) => genus.g.toLowerCase() === current);
    const rest = genera.filter((genus) => genus !== here);
    return (here ? [here, ...rest] : rest).slice(0, MAX_RESULTS);
  }
  const starts: Genus[] = [];
  const contains: Genus[] = [];
  for (const genus of genera) {
    const name = genus.g.toLowerCase();
    const abbr = genus.a?.toLowerCase().replace(/\.$/, '') ?? '';
    if (name.startsWith(query) || abbr.startsWith(query)) starts.push(genus);
    else if (name.includes(query)) contains.push(genus);
  }
  return starts.concat(contains).slice(0, MAX_RESULTS);
}

// A button showing the current genus that opens a search of every genus;
// picking one goes to `${basePath}/${genus}`. Given `options`, it searches
// those instead, and given `onPick`, calls it rather than navigating, with
// null for `clearLabel`'s option, which empties it.
export default function GenusInput({
  basePath,
  value,
  options,
  onPick,
  label = 'Genus',
  placeholder = 'None',
  clearLabel,
  heading = 'Most registered',
  countLabel = 'Orchids',
  busy = false,
}: {
  basePath?: string;
  // Lowercase, or empty for none.
  value: string;
  options?: Genus[];
  onPick?: (genus: string | null) => void;
  label?: string;
  // Shown when `value` is empty.
  placeholder?: string;
  clearLabel?: string;
  heading?: string;
  countLabel?: string;
  // Shows the spinner, as while the picked genus loads.
  busy?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const [pending, startTransition] = React.useTransition();
  // The genus being navigated to, shown in the button until it arrives.
  const [target, setTarget] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  const listId = React.useId();

  const { data: fetched = [], isLoading: fetching } = useSWR(
    options ? null : '/api/genera',
    fetchGenera,
    { revalidateOnFocus: false },
  );
  const genera = options ?? fetched;
  const isLoading = options ? false : fetching;
  const current = value.toLowerCase();
  const results = React.useMemo(
    () => search(genera, query, current),
    [genera, query, current],
  );
  // `clearLabel`'s option leads the list, while there's no query.
  const lead = clearLabel && current && !query.trim() ? 1 : 0;
  const total = results.length + lead;
  const at = Math.min(active, total - 1);

  const hrefOf = (genus: string) => `${basePath}/${genus.toLowerCase()}`;

  const pick = (genus: string | null) => {
    setOpen(false);
    if ((genus?.toLowerCase() ?? '') === current) return;
    if (onPick) return onPick(genus);
    if (genus === null) return;
    setTarget(genus);
    startTransition(() => router.push(hrefOf(genus)));
  };

  // Keep the highlighted result in view as the arrow keys move it.
  React.useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${at}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!total) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((at + 1) % total);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((at - 1 + total) % total);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(at < lead ? null : results[at - lead].g);
    }
  };

  const shown = pending && target ? target : capitalize(value);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery('');
          setActive(0);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant='outline'
          role='combobox'
          aria-expanded={open}
          aria-controls={listId}
          aria-busy={pending || busy}
          aria-label={`${label}: ${shown || placeholder}. Change genus`}
          className={style.trigger}
        >
          <span className={style.label}>{label}</span>
          {shown ? (
            <i className={style.value}>{shown}</i>
          ) : (
            <span className={`${style.value} ${style.placeholder}`}>
              {placeholder}
            </span>
          )}
          {pending || busy ? (
            <Loader2 className={style.spinner} />
          ) : (
            <ChevronsUpDown className={style.chevron} />
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent align='end' className={style.popover}>
        <div className={style.searchRow}>
          <Search className={style.searchIcon} />
          <input
            autoFocus
            value={query}
            placeholder='Search genera or abbreviations'
            aria-label='Search genera'
            aria-controls={listId}
            aria-activedescendant={total ? `${listId}-${at}` : undefined}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>

        <div className={style.heading}>
          {query.trim()
            ? `${results.length === MAX_RESULTS ? `Top ${MAX_RESULTS}` : results.length} ${results.length === 1 ? 'match' : 'matches'}`
            : heading}
          <span>{countLabel}</span>
        </div>

        <ul ref={listRef} id={listId} role='listbox' className={style.list}>
          {lead > 0 && (
            <li
              id={`${listId}-0`}
              data-index={0}
              role='option'
              aria-selected={false}
              data-active={at === 0}
              className={style.option}
              onMouseEnter={() => setActive(0)}
              onClick={() => pick(null)}
            >
              <X className={style.check} />
              {clearLabel}
            </li>
          )}
          {isLoading && <li className={style.note}>Loading genera…</li>}
          {!isLoading && !results.length && (
            <li className={style.note}>
              {query.trim()
                ? `No genus matches “${query.trim()}”`
                : 'No genera to choose from'}
            </li>
          )}
          {results.map((genus, r) => {
            const k = r + lead;
            const selected = genus.g.toLowerCase() === current;
            return (
              <li
                key={genus.g}
                id={`${listId}-${k}`}
                data-index={k}
                role='option'
                aria-selected={selected}
                data-active={k === at}
                className={style.option}
                onMouseEnter={() => {
                  setActive(k);
                  if (!onPick) router.prefetch(hrefOf(genus.g));
                }}
                onClick={() => pick(genus.g)}
              >
                <i className={style.name}>{genus.g}</i>
                {genus.a && genus.a !== genus.g && (
                  <span className={style.abbr}>{genus.a}</span>
                )}
                {selected && (
                  <Check className={style.check} aria-label='Current genus' />
                )}
                <span className={style.count}>{fmt.format(genus.c)}</span>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
