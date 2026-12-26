// EPUB paths are relative to the document containing the link. Never
// follow remote links, resolve outside the archive or render book markup.
export function bookPath(path, href) {
  const target = decodeURIComponent(href.split(/[?#]/)[0]);
  if (!target) return path;
  if (/^[a-z][a-z0-9+.-]*:|^\/|\\/i.test(target)) return null;
  const parts = path.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') {
      if (!parts.pop()) return null;
    } else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

function section(path, doc) {
  const name = path.split('/').pop().replace(/[_-]/g, ' ');
  const number = name.match(/\b(?:chapter|chap|ch)\s*0*(\d{1,4})\b/i);
  if (!doc.chapters.length && number && +number[1]) doc.chapters.push(+number[1]);
  if (doc.chapters.length) return 'body';
  if (doc.role !== 'unknown') return doc.role;
  if (/\b(introduction|prologue)\b/i.test(name)) return 'introduction';
  if (/\b(postscript|afterword|epilogue)\b/i.test(name)) return 'postscript';
  if (/\backnowledg(e)?ments\b/i.test(name)) return 'acknowledgments';
  if (/\bfurther reading\b/i.test(name)) return 'reading';
  if (/\b(about the author|endnotes|bibliography|next reads|index|colophon)\b/i.test(name)) return 'back';
  if (/\b(cover|title page|copyright|dedication|contents|toc|foreword)\b/i.test(name)) return 'front';
  return 'unknown';
}

function links(documents, files, spine) {
  const targets = new Set();
  const covered = new Set();
  let missing = 0, broken = 0, count = 0;
  for (const [path, doc] of documents) {
    for (const list of [doc.toc, doc.pageLinks]) {
      for (const href of list) {
        if (++count > 40000) throw new Error('Excessive navigation');
        try {
          const dest = bookPath(path, href);
          if (!dest) { broken++; continue; }
          const id = decodeURIComponent(href.split('#')[1] || '');
          if (list === doc.toc) {
            targets.add(dest + '#' + id);
            if (!files.has(dest)) { missing++; continue; }
            if (spine.has(dest)) covered.add(dest);
            else if (dest !== path) broken++;
          }
          if (!files.has(dest) || (id && !documents.get(dest)?.ids.has(id))) broken++;
        } catch { broken++; }
      }
    }
  }
  return { targets: targets.size, covered, missing, broken };
}

// A print page may be attached to a caption after the next page's text.
// Check the set of markers, not their original XML order.
function sequence(numbers) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const gap = sorted.findIndex((n, i) => i > 0 && n !== sorted[i - 1] + 1);
  return {
    count: sorted.length, first: sorted[0], last: sorted.at(-1),
    gap: gap === -1 ? null : sorted[gap - 1] + 1
  };
}

// Only return counts and flags to the UI. A well-formed archive, long
// text or closing punctuation alone cannot establish completeness.
export function assessBook({ documents, files, spine, missingAssets, coverage }) {
  const nav = links(documents, files, spine);
  const sections = new Set();
  const chapterNumbers = [], pageNumbers = [];
  let words = 0, preview = false, ending = null, lastChapter = null;
  let chapterFiles = 0, linkedChapters = 0, shortChapters = 0;
  let mixedNumbering = false;
  for (const path of spine) {
    const doc = documents.get(path);
    const role = section(path, doc);
    sections.add(role);
    preview ||= doc.preview;
    for (const page of doc.pages) pageNumbers.push(page);
    if (['front', 'toc', 'back', 'acknowledgments', 'reading'].includes(role)) continue;
    mixedNumbering ||= doc.unnumbered;
    words += doc.words;
    if (doc.chapters.length) {
      for (const number of doc.chapters) chapterNumbers.push(number);
      chapterFiles++;
      if (nav.covered.has(path)) linkedChapters++;
      if (doc.words < 40) shortChapters++;
    }
    if (doc.words >= 40 || doc.chapters.length || role === 'postscript') {
      ending = doc.endsCleanly;
      if (role !== 'postscript') lastChapter = ending;
    }
  }
  const chapters = sequence(chapterNumbers);
  const pages = sequence(pageNumbers);
  const restarted = chapterNumbers.some((n, i) => i && n < chapterNumbers[i - 1]);
  const ordered = !restarted && !chapters.gap && chapters.first === 1 && chapters.count >= 3;
  const continuous = pages.count >= 10 && !pages.gap;
  const closing = ['postscript', 'acknowledgments', 'reading', 'back'].some(k => sections.has(k));
  const endsCleanly = ending === false || lastChapter === false ? false : ending;
  const report = {
    words, chapters, pages, ordered, endsCleanly, intro: sections.has('introduction'),
    postscript: sections.has('postscript'), acknowledgments: sections.has('acknowledgments'),
    reading: sections.has('reading'), closing, files: files.size, missingAssets,
    links: nav.targets, brokenLinks: nav.missing + nav.broken
  };
  const result = (level, reason) => ({ ...report, level, reason });
  if (preview) return result('incomplete', 'sample');
  if (coverage && !coverage.passes()) return result('incomplete', 'coverage');
  if (nav.missing) return result('incomplete', 'missingFile');
  if (!mixedNumbering && !restarted && chapters.first === 1 && chapters.count >= 3 && chapters.gap) {
    return result('incomplete', 'chapterGap');
  }
  if (nav.broken) return result('uncertain', 'links');
  if (missingAssets) return result('uncertain', 'assets');
  if (pages.gap) return result('uncertain', 'pages');
  if (endsCleanly === false) return result('uncertain', 'ending');
  if (shortChapters || chapters.gap || (chapters.first && chapters.first > 1)) {
    return result('uncertain', 'chapters');
  }
  const mapped = nav.targets >= 3 && nav.covered.size >= 3 && chapterFiles === linkedChapters;
  // A publisher-specific coverage check is also independent evidence.
  const evidence = [ordered, continuous, closing, mapped, Boolean(coverage)].filter(Boolean).length;
  if (words >= 5000 && endsCleanly && evidence >= 3 && (mapped || coverage)) {
    return result('likely', 'consistent');
  }
  return result('uncertain', 'limited');
}
