import { createHash } from 'node:crypto';
import { personalBooks, readPersonalBook, readerConfig } from '../src/lib/kindle/personal.js';

const entries = personalBooks();
if (!readerConfig() || !entries.length) {
  console.error('Set KINDLE_ACCESS_CODE and KINDLE_EPUB_SOURCES before checking your personal collection.');
  process.exitCode = 1;
}
for (const [index, entry] of entries.entries()) {
  let fingerprint;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const copy = await readPersonalBook(entry, new AbortController().signal);
      if (!copy) throw new Error();
      const hash = createHash('sha256').update(copy.bytes).digest('hex');
      if (attempt && fingerprint !== hash) throw new Error();
      fingerprint = hash;
    }
    console.log('Source %d passed two independent reads. SHA-256 %s', index + 1, fingerprint);
  } catch {
    // Fetch errors can contain the entire private URL.
    console.error('Source %d did not return the same valid EPUB twice. Check its link, permissions and edition.', index + 1);
    process.exitCode = 1;
  }
}
