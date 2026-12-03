'use client';

import { useEffect } from 'react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Padded } from 'components/container/container';
import { H2 } from 'components/layout';

import style from './error.module.scss';

// When a page or its data fails on the server, such as a database error.
// Renders inside the layout with the header, so search still works.
export default function Error({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <Padded>
      <H2>Something went wrong</H2>
      <p className={style.text}>
        This page couldn&apos;t be loaded. It&apos;s probably temporary.
      </p>
      <div className={style.actions}>
        <Button className='cursor-pointer' onClick={() => retry()} variant='outline'>
          Try again
        </Button>
        <Link href='/'>Go to the home page</Link>
      </div>
    </Padded>
  );
}
