import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectDocument } from '../src/lib/kindle/book-document.js';

const body = (content, title = '') => inspectDocument(
  '<html><head><title>' + title + '</title></head><body>' + content + '</body></html>'
);

test('counts visible words across inline markup without rendering or counting hidden text', () => {
  const doc = body(`
    <script>throw new Error('not executable')</script><style>p { display: none; }</style>
    <span hidden>Not shown.</span><span style="visibility: hidden">Not shown.</span>
    <div aria-hidden="true"><p>Invisible words.</p></div>
    <figure><figcaption>Photograph caption</figcaption></figure>
    <p>At <i>day</i>break the nave&rsquo;s gate opened once more.</p>
    <nav><a href="next.html">Next chapter</a></nav>`, 'Book title');
  assert.equal(doc.words, 8);
  assert.equal(doc.endsCleanly, true);
  assert.deepEqual(doc.toc, []);
});

test('interprets print page markers, named anchors and explicit chapter headings only', () => {
  const doc = body(`
    <section epub:type="chapter" id="chapter"><h1>Chapter <span>04</span>: Morning</h1>
    <p>See Chapter 70 for more.</p><a name="page_22"/>
    <span role="doc-pagebreak" id="second" aria-label="Page 23"/>
    <a epub:type="pagebreak" title="24" id="third"></a><span epub:type="pagebreak">25</span>
    <h2>1998</h2><aside epub:type="footnote"><h2>Chapter 96</h2></aside></section>`);
  assert.deepEqual(doc.chapters, [4]);
  assert.deepEqual(doc.pages, [22, 23, 24, 25]);
  assert.deepEqual(doc.ids, new Set(['chapter', 'page_22', 'second', 'third']));
  assert.equal(doc.role, 'body');
  assert.deepEqual(body('<h1>Notes</h1><h2>Chapter 5</h2>').chapters, []);
});

test('recognizes explicit Roman and written chapter numbers without counting ordinary headings', () => {
  const doc = body('<h2><span class="caption">A garden</span><br/>CHAPTER II.</h2>' +
    '<h2>Chapter XLIX</h2><h2>Chapter Six</h2><h2>Chapter Twenty-One: Morning</h2>' +
    '<h2>Chapter Thirty two</h2><h2>Chapter One Hundred</h2><h2>III</h2><h2>Chapter VX</h2><h2>CHAPTERXXVII.</h2>');
  assert.deepEqual(doc.chapters, [2, 49, 6, 21, 32, 27]);
  assert.equal(doc.unnumbered, true);
});

test('separates EPUB navigation types even when the navigation is visually hidden', () => {
  const doc = body(`
    <nav hidden epub:type="toc"><h1>Table of Contents</h1>
      <ol><li><a href="../part%201.xhtml#start">Chapter 1</a></li></ol></nav>
    <nav role="doc-pagelist" epub:type="page-list"><a href="a.xhtml#p2">2</a></nav>
    <nav epub:type="landmarks"><a href="about.xhtml">About</a></nav>`);
  assert.deepEqual(doc.toc, ['../part%201.xhtml#start']);
  assert.deepEqual(doc.pageLinks, ['a.xhtml#p2']);
  assert.equal(doc.role, 'toc');
  assert.equal(doc.words, 0);
  assert.deepEqual(doc.chapters, []);
});

test('accepts untyped HTML contents and namespaced EPUB 2 NCX navigation', () => {
  const doc = body('<h1>Contents</h1><p><a href="one.html">Chapter 1</a></p>');
  assert.equal(doc.role, 'toc');
  assert.deepEqual(doc.toc, ['one.html']);
  assert.equal(doc.words, 0);
  const ncx = inspectDocument(`
    <n:ncx><n:navMap><n:navPoint><n:content src="book.xhtml#one"/>
    <n:navPoint><n:content src="book.xhtml#two"/></n:navPoint></n:navPoint></n:navMap>
    <n:pageList><n:pageTarget><n:content src="book.xhtml#page2"/></n:pageTarget></n:pageList>
    <n:navList><n:content src="other.xhtml"/></n:navList></n:ncx>`);
  assert.deepEqual(ncx.toc, ['book.xhtml#one', 'book.xhtml#two']);
  assert.deepEqual(ncx.pageLinks, ['book.xhtml#page2']);
  assert.equal(ncx.words, 0);
});

test('identifies section roles from markup and headings', () => {
  for (const [label, role] of [
    ['Copyright', 'front'], ['Introduction', 'introduction'], ['Afterword', 'postscript'],
    ['Acknowledgements', 'acknowledgments'], ['Further Reading', 'reading'], ['Bibliography', 'back']
  ]) assert.equal(body('<h2>' + label + '</h2>').role, role);
  assert.equal(body('<section role="doc-epilogue"><p>An ending.</p></section>').role, 'postscript');
  assert.equal(body('<section epub:type="backmatter"><h1>Acknowledgments</h1></section>').role, 'acknowledgments');
  assert.equal(body('<section epub:type="frontmatter"><div epub:type="introduction">Hello</div></section>').role, 'introduction');
  assert.equal(body('<p>We found our papers on the table.</p>').role, 'unknown');
});

test('looks at the last substantial paragraph and recognizes closing quotes and multilingual endings', () => {
  const sentence = 'The last birds flew across the lake before the sun vanished';
  for (const end of ['.”', '؟', '。', '！', '।', '…', '.<sup><a epub:type="noteref">7</a></sup>']) {
    assert.equal(body('<p>' + sentence + end + '</p><p>End</p>').endsCleanly, true);
  }
  assert.equal(body('<p>' + sentence + '.</p><p>' + sentence + '</p>').endsCleanly, false);
  assert.equal(body('<p>' + sentence + '.</p><p>The End</p>').endsCleanly, true);
  assert.equal(body('<h1>Chapter 2</h1><p>Yes.</p>').endsCleanly, null);
  assert.equal(body('<div id="page12"><p>当月亮升起时，所有的小鸟都回家了。</p></div>').endsCleanly, true);
});

test('recognizes explicit notices without treating incidental text as a sample', () => {
  for (const message of [
    'End of sample.', 'You’ve reached the end of this free preview.',
    'Thank you for reading this sample!', 'To continue reading, buy the full book.'
  ]) assert.equal(body('<p>' + message + '</p>').preview, true, message);
  assert.equal(body('<p>We labeled each end of the sample with a date.</p>').preview, false);
  assert.equal(body('<p>End of the sample period is in June.</p>').preview, false);
  assert.equal(body('<span hidden>End of sample.</span>').preview, false);
});

test('rejects excessive nesting and oversized targets', () => {
  assert.throws(() => body('<div>'.repeat(200)));
  assert.throws(() => body('<nav epub:type="toc"><a href="' + 'x'.repeat(5000) + '">X</a></nav>'));
});
