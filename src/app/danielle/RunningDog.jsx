'use client';

import { useEffect, useRef } from 'react';
import { createScene } from './scene';
import styles from './dog.module.css';

export default function RunningDog() {
  const canvas = useRef(null);

  useEffect(() => createScene(canvas.current), []);

  return (
    <main className={styles.stage}>
      <canvas ref={canvas} tabIndex={0} role="img"
        aria-label="A rotating dog made of changing ASCII digits runs in place. Use the arrow keys to change the view and space to pause or resume."
      />
    </main>
  );
}
