'use client';

import React from 'react';
import { X } from 'lucide-react';

import style from './style.module.scss';

// Suggestions shown at once; type to narrow the rest.
const MAX_RESULTS = 12;

// A search of names, the tree's orchids or its people: those starting with
// the text, then those containing it. Picking one calls `onPick` with its
// index; the clear button empties the field and calls `onClear`. With
// `suggest`, an empty field lists the first names (put the likeliest
// first); `detail` adds a note beside each, such as a count.
export default function Find({
  names,
  italic,
  placeholder,
  picked,
  onPick,
  onClear,
  suggest = false,
  detail,
}: {
  names: string[];
  italic: (i: number) => boolean;
  placeholder: string;
  // The orchid picked, here or elsewhere: its name fills the field.
  picked: number | null;
  onPick: (i: number) => void;
  onClear: () => void;
  suggest?: boolean;
  detail?: (i: number) => string;
}) {
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const listId = React.useId();
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setQuery(picked === null ? '' : (names[picked] ?? ''));
    setOpen(false);
  }, [picked, names]);

  const lower = React.useMemo(() => names.map((n) => n.toLowerCase()), [names]);
  const results = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q)
      return suggest && picked === null
        ? lower.slice(0, MAX_RESULTS).map((_, i) => i)
        : [];
    const starts: number[] = [];
    const contains: number[] = [];
    for (let i = 0; i < lower.length; i++) {
      if (lower[i].startsWith(q)) {
        starts.push(i);
        if (starts.length >= MAX_RESULTS) break;
      } else if (contains.length < MAX_RESULTS && lower[i].includes(q)) {
        contains.push(i);
      }
    }
    return starts.concat(contains).slice(0, MAX_RESULTS);
  }, [lower, query, suggest, picked]);

  const pick = (i: number) => {
    setQuery(names[i]);
    setOpen(false);
    onPick(i);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + results.length) % results.length);
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      pick(results[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const showing = open && results.length > 0;

  const clear = () => {
    setQuery('');
    setOpen(false);
    onClear();
    inputRef.current?.focus();
  };

  return (
    <div className={style.findWrap}>
      <input
        ref={inputRef}
        className={style.find}
        role='combobox'
        aria-expanded={showing}
        aria-controls={listId}
        aria-autocomplete='list'
        aria-activedescendant={showing ? `${listId}-${active}` : undefined}
        aria-label={placeholder}
        placeholder={placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {(query || picked !== null) && (
        <button
          type='button'
          className={style.clear}
          aria-label='Clear'
          title='Clear'
          onClick={clear}
        >
          <X size={16} />
        </button>
      )}
      {showing && (
        <ul id={listId} role='listbox' className={style.results}>
          {results.map((i, n) => (
            <li
              key={i}
              id={`${listId}-${n}`}
              role='option'
              aria-selected={n === active}
              data-italic={italic(i)}
              // Before the input's blur closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(i);
              }}
              onMouseEnter={() => setActive(n)}
            >
              {names[i]}
              {detail && <span className={style.detail}>{detail(i)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
