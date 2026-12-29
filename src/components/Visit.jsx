'use client';

import { useEffect } from 'react';

// Shared across route changes, remounts and Strict Mode. A new document
// (including a reload) gets a new module instance and counts once.
let entry;
export function countEntry() {
  if (document.prerendering) return;
  entry ??= fetch('/api/map', { method: 'POST', keepalive: true, referrerPolicy: 'origin' })
    .catch(() => null);
  return entry;
}

export default function Visit() {
  useEffect(() => {
    if (document.prerendering) {
      document.addEventListener('prerenderingchange', countEntry, { once: true });
      return () => document.removeEventListener('prerenderingchange', countEntry);
    }
    countEntry();
  }, []);
  return null;
}
