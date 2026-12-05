import React from 'react';
import { Metadata } from 'next';
import Script from 'next/script';
import { Analytics } from '@vercel/analytics/react';
import cn from 'classnames';

import Footer from 'components/footer';
import ThemeSync from 'components/theme-sync';
import { APP_DESCRIPTION, APP_TITLE, APP_URL } from 'lib/constants';
import { THEME_INIT_SCRIPT } from 'lib/theme';
import { ibmPlexSans } from 'lib/utils';

import './globals.css';
import style from './style.module.scss';

export const metadata: Metadata = {
  appleWebApp: { capable: true, title: APP_TITLE },
  description: APP_DESCRIPTION,
  icons: [
    { rel: 'icon', url: `${APP_URL}/favicon.ico` },
    { rel: 'apple-touch-icon', url: `${APP_URL}/kitsunelogo.png` },
  ],
  manifest: `${APP_URL}/manifest.json`,
  title: `${APP_TITLE}: Discover orchids.`,
  openGraph: { images: ['/orchidex-share.png'] },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The theme script adds a class to <html> before React loads, so React
    // shouldn't flag that difference.
    <html className={style.html} lang='en' suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className={cn(style.body, ibmPlexSans.className)}>
        <ThemeSync />
        {process.env.NODE_ENV === 'production' && (
          <>
            <Script
              async
              src={`https://www.googletagmanager.com/gtag/js?id=G-QKTW85LHH3`}
            />
            <Script>
              {`window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', 'G-QKTW85LHH3');`}
            </Script>
          </>
        )}

        <div className={style.container}>
          {children}
          <Footer />
        </div>
      </body>

      <Analytics />
    </html>
  );
}
