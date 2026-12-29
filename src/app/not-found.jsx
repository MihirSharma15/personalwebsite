import Landscape from './_not-found/Landscape';
import styles from './_not-found/scene.module.css';

export const metadata = { title: '404 · Page not found' };

// Fixed outlines let the ink meet the line exactly, even before fonts load.
const four = 'M64 1 H68 V79 H73 Q82 79 85 72 L87 72 L84 87 H68 V101 C68 114 69 115 82 116 V119 H36 V116 C51 115 52 114 52 101 V87 H2 V83 Z M52 24 L11 79 H52 Z';
const zero = 'M44 0 C70 0 87 24 87 59 C87 95 69 120 43 120 C17 120 1 96 1 61 C1 25 19 0 44 0 Z M43 4 C27 4 19 25 19 58 C19 95 28 116 45 116 C61 116 69 95 69 62 C69 25 60 4 43 4 Z';

export default function NotFound() {
  return (
    <main className={styles.scene}>
      <Landscape />
      <h1 className={styles.title}>
        <span className={styles.numerals} role="img" aria-label="404">
          {[four, zero, four].map((d, index) => (
            <svg key={index} viewBox="0 0 88 120" aria-hidden="true">
              <path d={d} fill="currentColor" fillRule="evenodd" />
            </svg>
          ))}
        </span>
        <span className={styles.caption}>Page not found</span>
      </h1>
    </main>
  );
}
