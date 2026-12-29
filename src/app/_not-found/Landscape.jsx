'use client';

import { useEffect, useRef } from 'react';
import { paintLandscape } from './scenery';
import styles from './scene.module.css';

export default function Landscape() {
  const scene = useRef(null);
  const trigger = useRef(null);

  useEffect(() => paintLandscape(scene.current, trigger.current), []);

  return (
    <>
      <canvas ref={scene} aria-hidden="true" />
      <button className={styles.spruce} ref={trigger} type="button" aria-label="Let the spruce leaves fall" />
    </>
  );
}
