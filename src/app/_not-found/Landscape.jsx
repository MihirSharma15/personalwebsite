'use client';

import { useEffect, useRef } from 'react';
import { paintLandscape } from './scenery';
import styles from './scene.module.css';

export default function Landscape() {
  const scene = useRef(null);
  const tree = useRef(null);

  useEffect(() => paintLandscape(scene.current, tree.current), []);

  return (
    <>
      <canvas ref={scene} aria-hidden="true" />
      <div className={styles.ground}>
        <button ref={tree} type="button" aria-label="Shake the spruce to drop its leaves" />
      </div>
    </>
  );
}
