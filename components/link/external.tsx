'use client';

import cn from 'classnames';

import Link from 'next/link';

import { EventProperties, track, TrackArgs } from 'lib/analytics';

export const EXTERNAL_LINK_PROPS = {
  target: '_blank',
  rel: 'noreferrer noopener',
};

export default function ExternalLink<P extends EventProperties>({
  className,
  href,
  trackArgs,
  children,
}: {
  className?: string;
  href: string;
  trackArgs?: TrackArgs<P>;
  children: React.ReactNode;
}) {
  const handleTrack = trackArgs ? () => track<P>(...trackArgs) : undefined;

  return (
    <Link
      className={className}
      href={href}
      {...EXTERNAL_LINK_PROPS}
      onClick={handleTrack}
    >
      {children}
    </Link>
  );
}
