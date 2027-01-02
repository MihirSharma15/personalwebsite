import { Inflate } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { fold, matchesEditionTitle } from './metadata.js';
import { epubAuthors, epubTitles, partialTitle } from './epub-title.js';
import { coverageCheck } from './coverage.js';
import { inspectDocument } from './book-document.js';
import { assessBook, bookPath } from './completeness.js';

export const MAX_LOCAL_EPUB_BYTES = 25_000_000;
const decoder = new TextDecoder('utf-8', { fatal: true });
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const text = node => typeof node === 'string' ? node : node?.['#text'] || '';

function check(valid) {
  if (!valid) throw new Error('Invalid EPUB');
}

// Verify CRC-32 for every entry. Process artwork and fonts one chunk at
// a time without keeping a second copy or trying to decode them as text.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function read(entry, limit, binary = false) {
  check(entry && (binary || entry.size > 0) && entry.size <= limit);
  const { data, size, method, crc } = entry;
  const content = binary ? null : method === 8 ? new Uint8Array(size) : data;
  let sum = -1, offset = 0;
  function consume(chunk) {
    check(offset + chunk.length <= size);
    if (content && method === 8) content.set(chunk, offset);
    offset += chunk.length;
    for (let i = 0; i < chunk.length; i++) sum = (sum >>> 8) ^ crcTable[(sum ^ chunk[i]) & 255];
  }
  if (method === 8) {
    const stream = new Inflate(consume);
    for (let i = 0; i < data.length; i += 2048) {
      stream.push(data.subarray(i, i + 2048), i + 2048 >= data.length);
    }
  } else consume(data);
  check(offset === size && (~sum >>> 0) === crc);
  entry.verified = true;
  return binary ? null : decoder.decode(content);
}

// Keep views into the input, not a second copy of the ZIP.
function directory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = pos => view.getUint16(pos, true);
  const u32 = pos => view.getUint32(pos, true);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && u32(end) !== 0x06054b50) end--;
  check(u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length && !u32(end + 4));
  const count = u16(end + 10);
  const start = u32(end + 16);
  check(count === u16(end + 8) && count <= 4096 && start + u32(end + 12) === end);

  const files = new Map();
  let expanded = 0;
  let pos = start;
  for (let i = 0; i < count; i++) {
    check(u32(pos) === 0x02014b50 && !u16(pos + 34));
    const local = u32(pos + 42);
    const flags = u16(pos + 8);
    const method = u16(pos + 10);
    const crc = u32(pos + 16);
    const packed = u32(pos + 20);
    const size = u32(pos + 24);
    const length = u16(pos + 28);
    expanded += size;
    check(expanded <= 96_000_000 && length > 0 && length <= 1024);
    check(!(flags & 0x2041) && (method === 8 || (method === 0 && packed === size)));
    check(u32(local) === 0x04034b50 && u16(local + 6) === flags && u16(local + 8) === method);
    // Streaming writers put the sizes and checksum in a trailing descriptor.
    if (!(flags & 8)) {
      check(u32(local + 14) === crc && u32(local + 18) === packed && u32(local + 22) === size);
    }
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + length));
    check(u16(local + 26) === length && decoder.decode(bytes.subarray(local + 30, local + 30 + length)) === name);
    check(!files.has(name) && !/^[\/\\]|[\\\0]|(?:^|\/)\.\.?(?:\/|$)|^[a-z]+:/i.test(name));
    check(!/^META-INF\/(?:encryption|rights)\.xml$/i.test(name));
    const offset = local + 30 + length + u16(local + 28);
    check(offset + packed <= start);
    files.set(name, { local, method, size, crc, data: bytes.subarray(offset, offset + packed) });
    pos += 46 + length + u16(pos + 30) + u16(pos + 32);
  }
  check(pos === end);
  const ordered = [...files.values()].sort((a, b) => a.local - b.local);
  for (let i = 1; i < ordered.length; i++) {
    const previous = ordered[i - 1].data;
    check(previous.byteOffset - bytes.byteOffset + previous.length <= ordered[i].local);
  }
  const mime = files.get('mimetype');
  check(mime?.local === 0 && mime.method === 0 && read(mime, 20) === 'application/epub+zip');
  return files;
}

function metadata(entry) {
  const xml = read(entry, 512_000);
  check(!/<!DOCTYPE|<!ENTITY/i.test(xml) && XMLValidator.validate(xml) === true);
  return new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false }).parse(xml);
}

function authorParts(name) {
  const [last, given] = name.replace(/,?\s+\d{4}-\d{0,4}$/, '').split(',');
  return fold((given ? given + ' ' + last : last).replaceAll('.', ' ')).split(' ');
}

function matchesAuthor(a, b) {
  const first = authorParts(a);
  const second = authorParts(b);
  if (!first[0] || first.at(-1) !== second.at(-1)) return false;
  return first[0] === second[0] ||
    (Math.min(first[0].length, second[0].length) === 1 && first[0][0] === second[0][0]);
}

export async function validateLocalEpub(bytes, book) {
  if (!book) return false;
  const report = await inspectLocalEpub(bytes, book);
  return report.level === 'likely' || report.level === 'uncertain';
}

const invalid = { level: 'invalid', reason: 'file' };
const illustration = /<(?:\w+:)?(?:img|image|use|path|rect|circle|ellipse|line|polyline|polygon)\b/i;

// A null catalog book means the server already matched this edition.
// It still needs the same title-specific coverage checks.
export function inspectLocalEpub(bytes, book, signal) {
  return inspectArchive(bytes, { book, signal });
}

// Files opened independently have no catalog identity to assert. The caller
// can use the filename when the package has no displayable title.
export function inspectStandaloneEpub(bytes, signal) {
  return inspectArchive(bytes, { book: null, standalone: true, signal });
}

async function inspectArchive(bytes, { book, standalone, signal }) {
  let matched = false;
  try {
    signal?.throwIfAborted();
    if (!(bytes instanceof Uint8Array) || bytes.length > MAX_LOCAL_EPUB_BYTES ||
        (book !== null && ![book?.author, book?.title].every(v =>
          typeof v === 'string' && v.trim() && v.length <= 1024))) return invalid;
    const files = directory(bytes);
    const { container } = metadata(files.get('META-INF/container.xml'));
    const path = list(container.rootfiles.rootfile)[0]['@_full-path'];
    const { package: pkg } = metadata(files.get(path));
    const { title, mainTitle } = epubTitles(pkg.metadata) || {};
    const titles = list(pkg.metadata?.title).map(text);
    const details = {};
    if (standalone) {
      const name = title || titles.find(t => t.trim() && t.length <= 1024);
      const author = epubAuthors(pkg.metadata);
      if (name) details.title = name.replace(/\s+/g, ' ').trim();
      if (mainTitle && mainTitle !== title) details.mainTitle = mainTitle;
      if (author) details.author = author;
    }
    if (titles.some(t => partialTitle.test(t))) {
      return { ...details, level: 'incomplete', reason: 'sample' };
    }
    if (!title && !standalone) return invalid;
    if (book && (!matchesEditionTitle(title, book.title) ||
        !list(pkg.metadata.creator).some(c => matchesAuthor(text(c), book.author)))) {
      return { level: 'invalid', reason: 'identity' };
    }
    matched = true;

    const missing = { ...details, level: 'incomplete', reason: 'missingFile' };
    const items = list(pkg.manifest.item);
    const manifest = new Map(items.map(item => [item['@_id'], item]));
    const refs = list(pkg.spine.itemref);
    if (!refs.length || refs.length > 4096 || items.length > 4096 ||
        manifest.size !== items.length || manifest.has(undefined)) return invalid;
    const spine = new Set();
    for (const ref of refs) {
      const item = manifest.get(ref['@_idref']);
      if (!item) return missing;
      if (!['application/xhtml+xml', 'text/html', 'image/svg+xml'].includes(item['@_media-type'])) return invalid;
      const name = bookPath(path, item['@_href']);
      if (!name || !files.has(name)) return missing;
      spine.add(name);
    }
    const documents = new Map();
    const coverage = standalone ? null : coverageCheck(title);
    let hasContent = false;
    let lastYield = Date.now(), missingAssets = 0, totalIds = 0;
    async function yieldToReader() {
      if (Date.now() - lastYield < 18) return;
      await new Promise(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      lastYield = Date.now();
    }
    function inspect(name, markup) {
      const doc = inspectDocument(markup);
      totalIds += doc.ids.size + doc.toc.length + doc.pageLinks.length + doc.pages.length + doc.chapters.length;
      check(totalIds <= 200_000);
      documents.set(name, doc);
      return doc;
    }
    for (const name of spine) {
      const chapter = read(files.get(name), 4_000_000);
      const body = /<((?:\w+:)?(?:body|svg))\b[^>]*>/i.exec(chapter);
      if (!body) return missing;
      const start = body.index + body[0].length;
      const end = chapter.lastIndexOf('</' + body[1] + '>');
      const content = chapter.slice(start, end).trim();
      if (end <= start || !content) return missing;
      coverage?.add(chapter);
      const doc = inspect(name, chapter);
      // A picture book can have no prose, and a poem can be extremely short.
      if (standalone) hasContent ||= doc.words > 0 || illustration.test(content);
      await yieldToReader();
    }
    // Navigation files often sit outside the spine, especially EPUB 2 NCX.
    for (const item of items) {
      const name = bookPath(path, item['@_href']);
      if (!files.has(name)) { missingAssets++; continue; }
      if (!documents.has(name) && ['application/xhtml+xml', 'text/html', 'application/x-dtbncx+xml'].includes(item['@_media-type'])) {
        inspect(name, read(files.get(name), 4_000_000));
        await yieldToReader();
      }
    }
    for (const entry of files.values()) {
      if (entry.verified) continue;
      read(entry, 96_000_000, true);
      await yieldToReader();
    }
    const report = assessBook({ documents, files, spine, missingAssets, coverage });
    if (standalone && !hasContent && report.level !== 'incomplete') return missing;
    return { ...report, ...details };
  } catch {
    signal?.throwIfAborted();
    return matched ? { level: 'invalid', reason: 'damaged' } : invalid;
  }
}
