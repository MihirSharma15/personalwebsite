import { fold, matchesEditionTitle } from './metadata.js';

// Each group matches headings near the start, middle or end. Only the
// fixed labels below go into this pattern, never data from a file.
function landmarks(first, middle, last) {
  return new RegExp(`\\b(?:(${first})|(${middle})|(${last}))\\b`, 'g');
}

// https://books.google.com/books?id=ZPD4DwAAQBAJ
const essays = landmarks(
  'halleys comet|canada geese',
  'the yips|googling strangers',
  'the notes app|three farmers on their way to a dance'
);

// Chapters 1–2, 9–10 and 20–conclusion in the English table of contents.
// https://openlibrary.org/books/OL27918581M
const habits = landmarks(
  'the surprising power of atomic habits|how your habits shape your identity',
  'the role of family and friends in shaping your habits|how to find and fix the causes of your bad habits',
  'the downside of creating good habits|the secret to results that last'
);

// An intact ZIP can still be a retailer preview with a complete contents
// page. Substantial text between headings helps screen out such excerpts
// but cannot prove every page is present.
export function coverageCheck(title) {
  const pattern = matchesEditionTitle(title, 'The Anthropocene Reviewed') ? essays
    : matchesEditionTitle(title, 'Atomic Habits') ? habits : null;
  if (!pattern) return null;
  let words = 0;
  let first, middle, last;
  return {
    add(chapter) {
      // Don't count headings in an EPUB navigation section.
      const body = chapter.match(/<(?:\w+:)?body\b[^>]*>([\s\S]*?)<\/(?:\w+:)?body\s*>/i)?.[1] || '';
      const text = fold(body.replace(/<(?:\w+:)?nav\b[^>]*>[\s\S]*?<\/(?:\w+:)?nav\s*>/gi, ' ')
        .replace(/<[^<>]*>/g, ' ').replace(/&(?:#8217|#x2019|rsquo|apos);/gi, '’'));
      if (!text) return;
      let offset = 0;
      for (const match of text.matchAll(pattern)) {
        words += text.slice(offset, match.index).split(' ').length - 1;
        offset = match.index;
        if (match[1] && first == null) first = words;
        if (match[2] && first != null && middle == null && words >= first + 5000) middle = words;
        if (match[3] && middle != null && last == null && words >= middle + 5000) last = words;
      }
      words += text.slice(offset).split(' ').length;
    },
    passes() {
      return words >= 40_000 && last != null && words - last >= 300;
    }
  };
}
