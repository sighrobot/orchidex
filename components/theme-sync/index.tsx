'use client';

import React from 'react';
import { usePathname } from 'next/navigation';

import { applyTheme, readPreference } from 'lib/theme';

// Keeps the theme class on <html> after the page has loaded. THEME_INIT_SCRIPT
// sets it once, before the first paint, but React can render <html> again from
// the root layout, whose className doesn't include the theme: navigating to a
// 404 does. This puts it back before the browser paints.
export default function ThemeSync() {
  const pathname = usePathname();

  React.useLayoutEffect(() => {
    applyTheme(readPreference());
  }, [pathname]);

  React.useEffect(() => {
    const html = document.documentElement;
    // Toggling to the class already there changes nothing, so this can't loop.
    const observer = new MutationObserver(() => applyTheme(readPreference()));
    observer.observe(html, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return null;
}
