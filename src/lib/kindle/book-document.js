import { Parser } from 'htmlparser2';

const blockTag = /^(?:body|main|article|section|aside|header|footer|div|p|blockquote|pre|hr|nav|ol|ul|li|table|tr|td|th|figure|text|title)$/;
const invisible = /^(?:script|style|template|noscript|iframe|object|figcaption|caption|defs|desc|rt|rp)$/;
const notProse = /^(?:table|ol|ul|li|pre|header|footer|aside)$/;
const chapterLabel = /^(?:chapter|ch\.?)\s*(\d{1,4})(?![\p{L}\p{N}]|[.]\d)/iu;
const chapterNames = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const romanValues = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };

function chapterNumber(label, marked) {
  const digits = chapterLabel.exec(label)?.[1];
  if (digits) return Number(digits);
  if (marked && /^\d{1,3}$/.test(label)) return Number(label);
  // Require an explicit chapter label for words and Roman numerals, so
  // headings like “I” and “One Day” cannot introduce gaps on their own.
  const name = /^(?:chapter\s*|ch\.?\s+)([a-z]+(?:[- ]\w+)?)(?=$|\s*[.:—–])/i.exec(label)?.[1].toLowerCase();
  if (!name) return null;
  if (/^m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(name)) {
    return [...name].reduce((sum, letter, i) => {
      const value = romanValues[letter];
      return sum + (value < romanValues[name[i + 1]] ? -value : value);
    }, 0);
  }
  if (chapterNames.includes(name)) return chapterNames.indexOf(name);
  const [ten, one] = name.split(/[- ]/);
  const units = one ? chapterNames.indexOf(one) : 0;
  return tens.indexOf(ten) >= 2 && units >= 0 && units < 10 ? tens.indexOf(ten) * 10 + units : null;
}
const pageLabel = /^(?:page(?:break|num(?:ber)?)?|pg)[-_.:\s]*(\d{1,6})$/i;
const numeric = /^\d{1,6}$/;
const terminal = /[\p{Sentence_Terminal}…⋯][\s\p{Pe}\p{Pf}'"’”»›*†‡⁰¹²³⁴⁵⁶⁷⁸⁹]*(?:\[\d{1,4}\])?$/u;
const contents = /^(?:table of )?contents$/i;

function headingRole(label) {
  if (contents.test(label)) return 'toc';
  if (/^acknowledg(e)?ments?$/i.test(label)) return 'acknowledgments';
  if (/^(?:further|recommended|suggested|additional) reading\b|^reading (?:list|group guide)\b/i.test(label)) return 'reading';
  if (/^(?:postscript|afterword|epilogue)\b/i.test(label)) return 'postscript';
  if (/^(?:introduction|prologue)\b/i.test(label)) return 'introduction';
  if (/^(?:notes|endnotes|footnotes|bibliography|references|index|glossary|appendices|credits|about the author)$|^appendix\b/i.test(label)) return 'back';
  if (/^(?:cover|title page|copyright|dedication|foreword|preface|also by|praise for)\b/i.test(label)) return 'front';
  if (/^(?:chapter|part|conclusion)\b/i.test(label)) return 'body';
}

function semanticRole(types) {
  if (/\backnowledg(e)?ments?\b/.test(types)) return 'acknowledgments';
  if (/\b(?:afterword|epilogue|postscript)\b/.test(types)) return 'postscript';
  if (/\b(?:introduction|prologue)\b/.test(types)) return 'introduction';
  if (/\b(?:reading-list|further-reading)\b/.test(types)) return 'reading';
  if (/\b(?:backmatter|appendix|bibliography|endnotes|footnotes|index|glossary|colophon)\b/.test(types)) return 'back';
  if (/\b(?:frontmatter|copyright-page|cover|titlepage|dedication|preface|foreword)\b/.test(types)) return 'front';
  if (/\b(?:bodymatter|chapter|part|conclusion)\b/.test(types)) return 'body';
}

// A reference to a sample inside an essay isn't itself evidence of a preview.
function previewNotice(text) {
  if (text.length > 400) return false;
  const phrase = text.replace(/\s+/g, ' ').replace(/^[*~—– -]+/, '');
  const start = /^(?:(?:this is |you(?:'ve|’ve| have) reached )?(?:the )?end of|this concludes|thank you for reading|we hope you(?:'ve|’ve| have)? enjoyed) /i.exec(phrase);
  if (start) {
    return /^(?:(?:the|this|your|a) )?(?:(?:free|book|kindle|digital) )?(?:sample|preview|excerpt)(?:$|[.!…*—–-]| of (?:this|the) (?:book|ebook|novel)\b)/i.test(phrase.slice(start[0].length));
  }
  return /^to (?:continue|keep) reading[,:]? (?:please )?(?:buy|purchase|order) (?:the |a )?(?:full|complete) (?:book|edition|ebook)\b/i.test(phrase);
}

function limit(condition) {
  if (!condition) throw new Error('EPUB document too complex');
}

// No DOM is built. Keep only anchors, unresolved navigation targets and
// numeric evidence, discarding each text block as the parser moves on.
export function inspectDocument(markup) {
  limit(typeof markup === 'string' && markup.length <= 16_000_000);
  const result = {
    words: 0, endsCleanly: null, chapters: [], pages: [], ids: new Set(),
    toc: [], pageLinks: [], role: 'unknown', preview: false, unnumbered: false
  };
  const stack = [];
  let events = 0, stored = 0, priority = 0, attributes = 0;
  let legacyContents = false;
  let fragments = [];

  function classify(role, weight) {
    if (role && weight > priority) {
      result.role = role;
      priority = weight;
    }
  }

  function remember(collection, value) {
    if (!value) return;
    stored += value.length;
    limit(value.length <= 4096 && stored <= 2_000_000);
    if (collection === result.ids) {
      limit(collection.size < 32_768);
      collection.add(value);
    } else {
      limit(collection.length < 16_384);
      collection.push(value);
    }
  }

  function finishBlock(node) {
    if (!fragments.length) return;
    const text = fragments.join('').trim();
    fragments = [];
    if (!text) return;
    const label = text.length <= 512 ? text.replace(/\s+/g, ' ').replace(/[:.]$/, '') : '';
    const role = headingRole(label);
    if (node.tag === 'title') {
      classify(role, 2);
      if (role === 'toc') legacyContents = true;
      return;
    }
    if (node.nav) {
      if (node.nav.kind === 'nav' && role === 'toc') node.nav.kind = 'toc';
      return;
    }
    if (role === 'toc' && (node.heading || !result.words)) {
      legacyContents = true;
      classify('toc', 2);
      return;
    }
    if (legacyContents) {
      if (!node.heading || !role || node.linked) return;
      legacyContents = false;
    }
    if (previewNotice(text)) {
      result.preview = true;
      return;
    }
    if (node.heading && !node.notes) {
      const inNotes = ['back', 'reading', 'acknowledgments'].includes(result.role);
      const number = chapterNumber(label, node.chapter);
      if (!inNotes && number > 0) {
        limit(result.chapters.length < 4096);
        result.chapters.push(number);
      } else if (!inNotes && /^chapter\b/i.test(label)) {
        result.unnumbered = true;
      }
      if (!inNotes || (role && role !== 'body')) classify(role || (number && 'body'), 4);
    }
    let words = 0;
    for (const _ of text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[’'][\p{L}\p{M}\p{N}]+)*/gu)) words++;
    result.words += words;
    const continuous = text.length >= 12 && /[\p{Script=Han}\p{Script=Thai}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
    // A clipped paragraph can leave just a few words after a complete
    // sentence. Ignore standalone closing labels and page numbers.
    const tail = result.endsCleanly !== null && node.tag === 'p' && words >= 2 &&
      !/^(?:the end|finis|end of (?:book|part|volume) \w+)\.?$/i.test(text);
    if (!node.heading && !node.notProse && (tail || words >= 7 || (words && text.length >= 45) || continuous)) {
      result.endsCleanly = terminal.test(text.slice(-160));
    }
  }

  const parser = new Parser({
    onopentagname() { attributes = 0; },
    onattribute() { limit(++events <= 750_000 && ++attributes <= 256); },
    onopentag(name, attrs) {
      limit(stack.length < 128 && ++events <= 750_000);
      const tag = name.split(':').pop();
      const parent = stack.at(-1) || {};
      const types = ((attrs['epub:type'] || '') + ' ' + (attrs.role || '')).toLowerCase();
      const css = attrs.class || '';
      const id = attrs.id || attrs['xml:id'];
      remember(result.ids, attrs.id);
      remember(result.ids, attrs['xml:id']);
      if (tag === 'a') remember(result.ids, attrs.name);

      const heading = /^h[1-6]$/.test(tag) || /\bheading\b/.test(types) ||
        /(?:^|\s)(?:chapter[-_]?(?:title|num(?:ber)?)|chaptitle|heading|h[1-6])(?:\s|$)/i.test(css) ||
        (tag === 'p' && /(?:^|\s)chapter(?:\s|$)/i.test(css));
      const block = blockTag.test(tag) || heading;
      if (block) finishBlock(parent.block);
      const section = /^(?:body|main|section|article|div)$/.test(tag);
      const hidden = parent.hidden || invisible.test(tag) || /(?:^|\s)caption(?:\s|$)/i.test(css) || attrs.hidden != null ||
        attrs['aria-hidden'] === 'true' || /(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attrs.style || '') ||
        /\b(?:noteref|footnote|endnote)\b/.test(types);
      const notes = parent.notes || /\b(?:footnotes|endnotes|bibliography)\b/.test(types);
      const chapter = parent.chapter || /\bchapter\b/.test(types) || /\bchapter(?:[-_]?(?:title|num(?:ber)?))?\b/i.test(css);
      let nav = parent.nav;
      if (tag === 'navmap' || /\btoc\b/.test(types) ||
          ((section || tag === 'nav' || tag === 'ol' || tag === 'ul') &&
           (/^(?:toc|table[-_]?of[-_]?contents)$/i.test(id) || /(?:^|\s)toc(?:\s|$)/i.test(css) || contents.test(attrs['aria-label'])))) {
        nav = { kind: 'toc' };
      } else if (tag === 'pagelist' || /\bpage-?list\b/.test(types)) {
        nav = { kind: 'page' };
      } else if (tag === 'nav' || /\bnavigation\b/.test(types)) {
        nav = { kind: 'nav' };
      }
      if (tag === 'navmap' || tag === 'ncx') classify('toc', 2);
      if (!hidden && section && !nav && !parent.notes) {
        const specific = semanticRole(types.replace(/\b(?:back|front|body)matter\b/g, ''));
        classify(specific || semanticRole(types), specific ? 3 : 1);
      }
      const node = {
        tag, nav, hidden, notes, heading, chapter,
        body: parent.body || tag === 'body' || tag === 'svg' || (!stack.length && block),
        notProse: parent.notProse || notProse.test(tag)
      };
      node.block = block ? node : parent.block;
      if (node.body && !nav) {
        const labels = [attrs['aria-label'], attrs.title, id, attrs.name].map(s => s?.trim());
        const explicitPage = /\bpagebreak\b/.test(types) || /\b(?:pagenum|page[-_]?break)\b/i.test(css);
        if (explicitPage || (!attrs.href && labels.some(s => pageLabel.test(s)))) {
          const number = labels.map(s => pageLabel.exec(s)?.[1] || (numeric.test(s) && s)).find(Boolean);
          // A page ID may belong to a whole section of visible text.
          node.hidden = hidden || explicitPage || !block;
          node.page = { number, label: '' };
        }
      }
      const link = tag === 'a' ? attrs.href : tag === 'content' ? attrs.src : null;
      if (link) {
        if (node.block) node.block.linked = true;
        if (nav?.kind === 'page') remember(result.pageLinks, link);
        else if (nav?.kind === 'toc' || (!nav && legacyContents)) remember(result.toc, link);
      }
      stack.push(node);
      if (tag === 'br') fragments.push(' ');
    },
    ontext(text) {
      limit(++events <= 750_000);
      const node = stack.at(-1);
      if (!node) return;
      if (node.page && node.page.label.length < 32) node.page.label += text.slice(0, 32);
      if (node.block && !node.hidden && (node.body || node.tag === 'title') && (!node.nav || node.block.heading)) {
        fragments.push(text);
      }
    },
    onclosetag() {
      const node = stack.pop();
      if (node.page) {
        const page = node.page.number || node.page.label.trim();
        if (numeric.test(page) && Number(page) > 0) {
          limit(result.pages.length < 16_384);
          result.pages.push(Number(page));
        }
      }
      if (node.block === node) finishBlock(node);
    }
  }, { recognizeSelfClosing: true, recognizeCDATA: true });
  parser.end(markup);
  if (result.role === 'unknown' && !result.words && (result.toc.length || result.pageLinks.length)) result.role = 'toc';
  return result;
}
