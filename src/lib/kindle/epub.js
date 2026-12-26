import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { crc32, gunzipSync } from 'node:zlib';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { zipSync } from 'fflate';
import { fromBufferPromise } from 'yauzl';
import { editionTitle, matchesEditionTitle } from './metadata.js';
import { epubTitle, partialTitle } from './epub-title.js';
import { coverageCheck } from './coverage.js';
import { MAX_LOCAL_EPUB_BYTES, validateLocalEpub, inspectLocalEpub } from './local-epub.js';

// Leave room for multipart headers under the serverless request limit.
export const MAX_EPUB_BYTES = 4_000_000;

const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const text = node => String(node?.['#text'] ?? node ?? '');

function fold(value) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const primaryTitle = title => title.split(/;\s*or,|,\s*complete\b/i)[0];
// Preserve the Gutenberg index's historical alternative-title conventions.
function titleKey(title) {
  const bare = primaryTitle(editionTitle(title)).split(/:\s*(?:a novel|an autobiography)\b/i)[0];
  return fold(bare).replace(/^the /, '').replaceAll(' ', '');
}

function nameParts(name) {
  // OPF creators sometimes use library formatting, e.g. "Austen, Jane".
  const [surname, given] = name.replace(/,?\s+\d{4}-\d{0,4}$/, '').split(',');
  return fold(given ? given + ' ' + surname : surname).split(' ');
}

function sameAuthor(a, b) {
  const first = nameParts(a);
  const second = nameParts(b);
  if (!first[0] || first.at(-1) !== second.at(-1)) return false;
  // Allow omitted middle names and initials, but never match on surname alone.
  return first[0] === second[0] ||
    (Math.min(first[0].length, second[0].length) === 1 && first[0][0] === second[0][0]);
}

// scripts/update-gutenberg.py indexes the official metadata feed so lookups
// need no search page scraping. Never cache downloaded EPUBs in this index.
let titles;
function editions(book) {
  if (!titles) {
    const index = readFileSync(join(process.cwd(), 'src/data/gutenberg.json.gz'));
    titles = new Map();
    for (const [id, title, author] of JSON.parse(gunzipSync(index).toString())) {
      if (partialTitle.test(title)) continue;
      const key = titleKey(title);
      if (!titles.has(key)) titles.set(key, []);
      titles.get(key).push({ id, author });
    }
  }
  const matches = titles.get(titleKey(book.title)) || [];
  const ids = matches.filter(m => sameAuthor(m.author, book.author)).map(m => m.id);
  if (/^\d{1,6}$/.test(book.gutenbergId)) ids.unshift(Number(book.gutenbergId));
  return [...new Set(ids)].slice(0, 2);
}

async function readBytes(zip, entry) {
  const bytes = await buffer(await zip.openReadStreamPromise(entry));
  if (crc32(bytes) !== entry.crc32) throw new Error('Damaged EPUB');
  return bytes;
}

async function readEntry(zip, entry) {
  return (await readBytes(zip, entry)).toString('utf8');
}

const epubType = 'application/epub+zip';

// Some public releases include a newline in the MIME marker. Repackage only
// this specific defect. Preserve and check every file, including binary art.
async function fixMarker(zip, files) {
  const entries = Object.create(null);
  entries.mimetype = [Buffer.from(epubType), { level: 0 }];
  for (const [path, entry] of files) {
    if (/^META-INF\/signatures\.xml$/i.test(path)) throw new Error('Signed EPUB');
    if (path !== 'mimetype') entries[path] = await readBytes(zip, entry);
  }
  return Buffer.from(zipSync(entries, { level: 4 }));
}

async function readXml(zip, entry) {
  if (!entry || entry.uncompressedSize > 512_000) throw new Error('Invalid metadata');
  const xml = await readEntry(zip, entry);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('Invalid XML');
  }
  return new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false }).parse(xml);
}

// Never extract uploads to disk. Check the container, reading order, and chapter
// integrity rather than trusting the extension, response type or ZIP signature.
export async function validateEpub(bytes, book) {
  if (!await checkedEpub(bytes, book)) return false;
  // Recheck uploaded attachments on the mail endpoint independently of
  // the UI. The package and any supplied book identity were verified above.
  const report = await inspectLocalEpub(bytes, null);
  return report.level === 'likely' || report.level === 'uncertain';
}

async function checkedEpub(bytes, book, allowRepair = false) {
  if (!bytes?.length || bytes.length > MAX_EPUB_BYTES) return null;
  try {
    const zip = await fromBufferPromise(bytes, { strictFileNames: true });
    if (zip.entryCount > 4096) return null;
    const files = new Map();
    let expanded = 0;
    for await (const entry of zip.eachEntry()) {
      expanded += entry.uncompressedSize;
      if (expanded > 64_000_000 || entry.isEncrypted() || files.has(entry.fileName) ||
          /^META-INF\/(encryption|rights)\.xml$/i.test(entry.fileName)) return null;
      files.set(entry.fileName, entry);
    }
    const mime = files.get('mimetype');
    if (mime?.relativeOffsetOfLocalHeader !== 0 || mime.compressionMethod !== 0 ||
        mime.uncompressedSize > 22) return null;
    const marker = await readEntry(zip, mime);
    if (marker !== epubType) {
      if (!allowRepair || expanded > 12_000_000 ||
          (marker !== epubType + '\n' && marker !== epubType + '\r\n')) return null;
      return await checkedEpub(await fixMarker(zip, files), book);
    }

    const { container } = await readXml(zip, files.get('META-INF/container.xml'));
    const path = list(container.rootfiles.rootfile)[0]['@_full-path'];
    const { package: pkg } = await readXml(zip, files.get(path));
    const title = epubTitle(pkg.metadata);
    if (!title) return null;
    if (book && (!matchesEditionTitle(primaryTitle(title), primaryTitle(book.title)) ||
        !list(pkg.metadata.creator).some(c => sameAuthor(text(c), book.author)))) return null;

    const manifest = new Map(list(pkg.manifest.item).map(item => [item['@_id'], item]));
    const spine = list(pkg.spine.itemref);
    if (!spine.length || spine.length > 4096) return null;
    const checked = new Set();
    const coverage = coverageCheck(title);
    for (const ref of spine) {
      const item = manifest.get(ref['@_idref']);
      if (!['application/xhtml+xml', 'text/html', 'image/svg+xml'].includes(item['@_media-type'])) return null;
      const href = decodeURIComponent(item['@_href'].split('#')[0]);
      const entry = files.get(posix.join(posix.dirname(path), href));
      if (!entry?.uncompressedSize) return null;
      if (checked.has(entry)) continue;
      checked.add(entry);
      const chapter = await readEntry(zip, entry);
      if (!/<(?:\w+:)?(?:body|svg)\b/i.test(chapter)) return null;
      coverage?.add(chapter);
    }
    if (coverage && !coverage.passes()) return null;
    return bytes;
  } catch {
    return null;
  }
}

export async function fetchEpub(url, { headers, signal, book, archive = false } = {}) {
  const options = {
    cache: 'no-store', credentials: 'omit', redirect: 'error', headers,
    signal: signal ?? AbortSignal.timeout(7_000)
  };
  let response;
  if (archive) {
    // The canonical archive.org URL chooses a regional file server. Only
    // follow a redirect to this exact item on an HTTPS archive.org mirror.
    if (!url.startsWith('https://archive.org/download/') || headers) return null;
    response = await fetch(url, { ...options, redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (!location || !URL.canParse(location)) return null;
      const mirror = new URL(location);
      const path = new URL(url).pathname.slice('/download/'.length);
      if (mirror.protocol !== 'https:' || !mirror.hostname.endsWith('.archive.org') ||
          mirror.username || mirror.password || mirror.port || mirror.search || mirror.hash ||
          !mirror.pathname.endsWith('/items/' + path)) return null;
      response = await fetch(mirror, options);
    }
  } else {
    response = await fetch(url, options);
  }
  const bytes = await readEpubBytes(response, MAX_EPUB_BYTES);
  return bytes && checkedEpub(bytes, book, archive);
}

// Private files can go straight to the phone share sheet without a multipart
// email upload. The server supplies the trusted URL and optional digest.
export async function fetchShareableEpub(url, book, signal, sha256) {
  const response = await fetch(url, {
    cache: 'no-store', redirect: 'error', credentials: 'omit', signal
  });
  const bytes = await readEpubBytes(response, MAX_LOCAL_EPUB_BYTES);
  if (!bytes) return null;
  if (sha256 && createHash('sha256').update(bytes).digest('hex') !== sha256.toLowerCase()) return null;
  return await validateLocalEpub(bytes, book) ? bytes : null;
}

export async function readEpubBytes(response, limit) {
  if (response.status !== 200 || !response.body ||
      Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    if (response.ok || response.status === 404) return null;
    throw Object.assign(new Error(`Book provider returned ${response.status}`), { status: response.status });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return size ? Buffer.concat(chunks) : null;
}

export async function findEpub(book) {
  if (!book?.title || !book.author || partialTitle.test(book.title)) return null;
  const signal = AbortSignal.timeout(10_000);
  let error;
  for (const id of editions(book)) {
    // Both editions contain the full text. Illustrated editions can be too large.
    for (const suffix of ['-images', '']) {
      try {
        const url = `https://www.gutenberg.org/cache/epub/${id}/pg${id}${suffix}.epub`;
        const bytes = await fetchEpub(url, { signal, book });
        if (bytes) return { bytes, source: 'Project Gutenberg' };
      } catch (cause) {
        if (signal.aborted) throw cause;
        error = cause;
      }
    }
  }
  if (error) throw error;
  return null;
}
