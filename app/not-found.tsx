import { Metadata } from 'next';
import Link from 'next/link';

import { Padded } from 'components/container/container';
import { H2 } from 'components/layout';
import { APP_TITLE } from 'lib/constants';

import style from './not-found.module.scss';

export const metadata: Metadata = {
  title: `Not found - ${APP_TITLE}`,
};

// Every 404: notFound() anywhere in the app, and URLs no route matches.
// Next's default page follows the OS colour scheme, not the site's theme.
// It renders inside the layouts of the route that called notFound(), which
// already have the header.
export default function NotFound() {
  return (
    <Padded>
      <H2>Not found</H2>
      <p className={style.text}>
        There&apos;s no orchid, person or page here. Try searching above, or{' '}
        <Link href='/'>start from the home page</Link>.
      </p>
    </Padded>
  );
}
