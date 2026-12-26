import { Inflate } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { fold, matchesEditionTitle } from './metadata.js';
import { coverageCheck } from './coverage.js';

export const MAX_LOCAL_EPUB_BYTES = 25_000_000;
const decoder = new TextDecoder('utf-8', { fatal: true });
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const text = node => typeof node === 'string' ? node : node?.['#text'] || '';
const partial = /\b(?:sample|sampler|preview|excerpt|abridged|study guide|summary of|chapters? \d+ to \d+)\b/i;

function check(valid) {
  if (!valid) throw new Error('Invalid EPUB');
}

// ZIP CRC-32 is not checked by fflate. Verify each file that we read.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function read(entry, limit) {
  check(entry?.size > 0 && entry.size <= limit);
  const { data, size, method, crc } = entry;
  let content = data;
  if (method === 8) {
    // Stream small inputs into a fixed destination. A dishonest size field
    // can't make us inflate an arbitrarily large file before checking it.
    content = new Uint8Array(size);
    let offset = 0;
    const stream = new Inflate(chunk => {
      content.set(chunk, offset);
      offset += chunk.length;
    });
    for (let i = 0; i < data.length; i += 2048) {
      stream.push(data.subarray(i, i + 2048), i + 2048 >= data.length);
    }
    check(offset === size);
  }
  let sum = -1;
  for (let i = 0; i < size; i++) sum = (sum >>> 8) ^ crcTable[(sum ^ content[i]) & 255];
  check((~sum >>> 0) === crc);
  return decoder.decode(content);
}

// Index ordinary single-disk ZIP entries without inflating artwork, fonts
// or other assets. Keep views into the input, not a second copy of the ZIP.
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

function relativePath(path, href) {
  const parts = path.split('/').slice(0, -1);
  const target = decodeURIComponent(href.split('#')[0]);
  check(!/^[a-z]+:|^\/|\\/i.test(target));
  for (const part of target.split('/')) {
    if (part === '..') check(parts.pop());
    else if (part !== '.') parts.push(part);
  }
  return parts.join('/');
}

export async function validateLocalEpub(bytes, book) {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length > MAX_LOCAL_EPUB_BYTES ||
        ![book?.author, book?.title].every(v => typeof v === 'string' && v.trim() && v.length <= 1024)) return false;
    const files = directory(bytes);
    const { container } = metadata(files.get('META-INF/container.xml'));
    const path = list(container.rootfiles.rootfile)[0]['@_full-path'];
    const { package: pkg } = metadata(files.get(path));
    const titles = list(pkg.metadata.title).map(text);
    if (!titles[0] || titles[0].length > 1024 || !fold(titles[0]) || titles.some(t => partial.test(t)) ||
        !matchesEditionTitle(titles[0], book.title) ||
        !list(pkg.metadata.creator).some(c => matchesAuthor(text(c), book.author))) return false;

    const items = list(pkg.manifest.item);
    const manifest = new Map(items.map(item => [item['@_id'], item]));
    const spine = list(pkg.spine.itemref);
    if (!spine.length || spine.length > 4096 || manifest.size !== items.length || manifest.has(undefined)) return false;
    const checked = new Set();
    const coverage = coverageCheck(titles[0]);
    let lastYield = Date.now();
    for (const ref of spine) {
      const item = manifest.get(ref['@_idref']);
      if (!['application/xhtml+xml', 'text/html', 'image/svg+xml'].includes(item['@_media-type'])) return false;
      const entry = files.get(relativePath(path, item['@_href']));
      if (checked.has(entry)) continue;
      const chapter = read(entry, 4_000_000);
      const body = /<((?:\w+:)?(?:body|svg))\b[^>]*>/i.exec(chapter);
      if (!body) return false;
      const start = body.index + body[0].length;
      const end = chapter.lastIndexOf('</' + body[1] + '>');
      if (end <= start || !chapter.slice(start, end).trim()) return false;
      coverage?.add(chapter);
      checked.add(entry);
      // Let the phone paint between batches of chapters.
      if (Date.now() - lastYield > 20) {
        await new Promise(resolve => setTimeout(resolve, 0));
        lastYield = Date.now();
      }
    }
    return coverage?.passes() ?? true;
  } catch {
    return false;
  }
}
