import { strToU8, zipSync } from "fflate";

const xmlText = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Generate an original, tiny EPUB in memory. No books or binary fixtures on disk.
export function makeEpub({ title = "Blue Morning", author = "Robin May", extra = {} } = {}) {
  const parts = {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
      <rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles>
    </container>`,
    "book.opf": `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
      <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
        <dc:identifier id="uid">urn:uuid:34500adb-00e4-4b54-906d-842066ae5f9a</dc:identifier>
        <dc:title>${xmlText(title)}</dc:title><dc:creator>${xmlText(author)}</dc:creator><dc:language>en</dc:language>
        <meta property="dcterms:modified">2025-01-01T00:00:00Z</meta>
      </metadata>
      <manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest>
      <spine><itemref idref="one"/></spine>
    </package>`,
    "one.xhtml": `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
      <head><title>Morning</title></head>
      <body><nav epub:type="toc"><ol><li><a href="#start">Morning</a></li></ol></nav>
      <p id="start">A bluejay sang, and the sun answered.</p></body></html>`,
    ...extra,
  };
  const files = Object.entries(parts).map(([path, data]) => [path, strToU8(data)]);
  return Buffer.from(zipSync(Object.fromEntries(files), { level: 0 }));
}

// Generated filler only. Public chapter labels exercise coverage checks
// without shipping any book text or treating the fixture as an edition.
export function essayFixture(options = {}) {
  const { title = 'The Anthropocene Reviewed', author = 'John Green', extra = {} } = options;
  return sectionFixture(title, author, extra, ['Canada Geese', 'The Yips', 'The Notes App']);
}

export function atomicFixture(options = {}) {
  const { title = 'Atomic Habits', author = 'James Clear', extra = {} } = options;
  return sectionFixture(title, author, extra, [
    'The Surprising Power of Atomic Habits',
    'The Role of Family and Friends in Shaping Your Habits',
    'The Downside of Creating Good Habits'
  ]);
}

function sectionFixture(title, author, extra, headings) {
  const words = '<p>Fixture for checking reading order. </p>'.repeat(3000);
  const body = headings.map(heading =>
    '<h1>' + heading + '</h1>' + words).join('');
  return makeEpub({ title, author, extra: { 'one.xhtml': '<html><body>' + body + '</body></html>', ...extra } });
}
