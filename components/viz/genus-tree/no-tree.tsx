import React from 'react';
import Link from 'next/link';

import { H2 } from 'components/layout';
import GenusInput from 'components/genus-input';
import Toolbar from 'components/toolbar/toolbar';

import style from './style.module.scss';

const fmt = new Intl.NumberFormat('en-US');

// A genus with no registered hybrids has no tree: say so, and offer the
// genera with the most.
export default function NoTree({
  genus,
  genera,
}: {
  genus: string;
  genera: { genus: string; hybrids: number }[];
}) {
  return (
    <div>
      <H2 className='sr-only'>
        <i>{genus}</i> genus tree
      </H2>
      <Toolbar
        leading={
          <GenusInput
            value={genus.toLowerCase()}
            basePath='/learn/genus-tree'
            keepParams
          />
        }
      />
      <div className={style.noTree}>
        <p>
          No hybrids are registered in <i>{genus}</i>, so it has no tree. The
          genera with the most hybrids:
        </p>
        <ul>
          {genera.map((g) => (
            <li key={g.genus}>
              <Link
                href={`/learn/genus-tree/${encodeURIComponent(g.genus.toLowerCase())}`}
              >
                <i>{g.genus}</i>
              </Link>{' '}
              ({fmt.format(g.hybrids)} hybrids)
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
