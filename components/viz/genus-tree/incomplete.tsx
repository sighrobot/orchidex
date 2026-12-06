import React from 'react';
import Link from 'next/link';

import { H2 } from 'components/layout';
import GenusInput from 'components/genus-input';
import Toolbar from 'components/toolbar/toolbar';

import type { GenusTreeData } from 'lib/fetchers/genusTree';

import style from './style.module.scss';

const fmt = new Intl.NumberFormat('en-US');

// For now the tree is drawn only for a genus whose every hybrid has both
// parents resolved within the genus. Any other genus gets how far it falls
// short, and the genera that can be drawn.
export default function Incomplete({
  data,
  complete,
}: {
  data: GenusTreeData;
  complete: { genus: string; hybrids: number }[];
}) {
  const { genus, hybrids, outside, unresolved } = data;
  const pct = hybrids ? Math.floor((data.complete / hybrids) * 1000) / 10 : 0;

  return (
    <div>
      <H2 className='sr-only'>
        <i>{genus}</i> genus tree
      </H2>
      <Toolbar
        leading={
          <GenusInput value={genus.toLowerCase()} basePath='/learn/genus-tree' />
        }
      />
      <div className={style.incomplete}>
        {hybrids === 0 ? (
          <p>
            No hybrids are registered in <i>{genus}</i>, so it has no tree.
          </p>
        ) : (
          <>
            <p>
              The genus tree can only draw a genus whose every hybrid has both
              parents in the same genus. <i>{genus}</i> has{' '}
              {fmt.format(hybrids)} hybrids, {pct}% of them complete:
            </p>
            <ul>
              {outside > 0 && (
                <li>
                  {fmt.format(outside)} with a parent from another genus
                </li>
              )}
              {unresolved > 0 && (
                <li>
                  {fmt.format(unresolved)} with a parent we can&rsquo;t
                  identify
                </li>
              )}
            </ul>
          </>
        )}
        <p>Genera with a complete tree:</p>
        <ul>
          {complete.map((g) => (
            <li key={g.genus}>
              <Link href={`/learn/genus-tree/${encodeURIComponent(g.genus.toLowerCase())}`}>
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
