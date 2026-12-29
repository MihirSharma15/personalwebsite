'use client';

import { useEffect, useRef } from 'react';
import { paintLandscape } from './scenery';

export default function Landscape() {
  const scene = useRef(null);

  useEffect(() => paintLandscape(scene.current), []);

  return <canvas ref={scene} aria-hidden="true" />;
}
