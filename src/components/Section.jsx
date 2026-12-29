'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';

// The canvas paints the text. Native links above it handle taps, keyboard
// navigation and the browser's usual open-in-new-tab actions.
export default function Section({ section }) {
  const linkLayer = useRef(null);
  useEffect(() => {
    let cancelled = false;

    import('@/lib/renderer.js').then(renderer => {
      if (!cancelled) renderer.setSection(section, linkLayer.current);
    });

    return () => {
      cancelled = true;
    };
  }, [section]);

  if (!section.links) return null;
  return (
    <div className="manuscript-links" ref={linkLayer}>
      {Object.entries(section.links).map(([label, href]) => (
        <Link key={label} href={href} aria-label={label}
          target={href.startsWith('/') ? undefined : '_blank'} rel="noopener" />
      ))}
    </div>
  );
}
