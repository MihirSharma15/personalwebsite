'use client';

import { useContext, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, Search as Magnifier, X } from 'lucide-react';
import { books } from '@/lib/kindle/shelf';
import { workKey } from '@/lib/kindle/metadata';
import { BookCard, LibraryContext, useReadingPosition } from './Library';
import SendEpub from './SendEpub';

function Row({ title, items }) {
  const list = useRef(null);
  const [edges, setEdges] = useState([true, false]);
  function measure() {
    const { scrollLeft, clientWidth, scrollWidth } = list.current;
    setEdges([scrollLeft <= 1, scrollLeft + clientWidth >= scrollWidth - 1]);
  }
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(list.current);
    return () => observer.disconnect();
  }, []);
  function move(direction) {
    const node = list.current;
    const step = node.children[1].offsetLeft - node.children[0].offsetLeft;
    node.scrollBy({ left: direction * Math.round(node.clientWidth / step) * step });
  }
  return (
    <section className="bl-shelf" aria-label={title}>
      <div className="bl-rowhead">
        <h2>{title}</h2>
        <div>
          <button className="bl-icon" disabled={edges[0]} onClick={() => move(-1)} aria-label={'Previous ' + title}><ArrowLeft /></button>
          <button className="bl-icon" disabled={edges[1]} onClick={() => move(1)} aria-label={'More ' + title}><ArrowRight /></button>
        </div>
      </div>
      <div className="bl-grid bl-row" ref={list} onScroll={measure}>
        {items.map(book => <BookCard book={book} key={book.id} />)}
      </div>
    </section>
  );
}

export default function Search({ fiction }) {
  // Browser Back can restore a cached Next.js page with a newer query string.
  const urlQuery = (useSearchParams().get('q') || '').slice(0, 180);
  const { browse } = useContext(LibraryContext);
  useReadingPosition();
  const [query, setQuery] = useState(urlQuery);
  const [result, setResult] = useState(() => browse.current.result);
  const [retry, setRetry] = useState(0);
  const [paging, setPaging] = useState('');
  const moreRequest = useRef(null);
  const input = useRef(null);
  const term = query.trim();

  useEffect(() => {
    setQuery(value => value.trim() === urlQuery ? value : urlQuery);
  }, [urlQuery]);
  useEffect(() => {
    setPaging('');
    return () => {
      moreRequest.current?.abort();
      moreRequest.current = null;
    };
  }, [term]);
  useEffect(() => {
    if (!term) return;
    // Return to the same results without replacing them with loading placeholders.
    if (browse.current.result?.term === term) {
      setResult(browse.current.result);
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      try {
        const res = await fetch('/api/kindle/search?q=' + encodeURIComponent(term), { signal: controller.signal });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!controller.signal.aborted) {
          const result = { ...data, term };
          if (!result.degraded) browse.current.result = result;
          setResult(result);
        }
      } catch {
        if (!controller.signal.aborted) setResult({ term, books: [], degraded: true });
      }
    }, 320);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [term, retry, browse]);

  async function showMore() {
    if (moreRequest.current || result.nextOffset == null) return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setPaging('loading');
    try {
      const params = new URLSearchParams({ q: term, offset: result.nextOffset });
      const res = await fetch('/api/kindle/search?' + params, { signal: controller.signal });
      if (!res.ok) throw new Error();
      const page = await res.json();
      if (controller.signal.aborted) return;
      const known = new Set(result.books.map(workKey));
      const ids = new Set(result.books.map(book => book.id));
      const extra = page.books.filter(book => !ids.has(book.id) && !known.has(workKey(book)));
      const updated = { ...result, nextOffset: page.nextOffset, books: [...result.books, ...extra] };
      browse.current.result = updated;
      setResult(updated);
      setPaging(extra.length ? '' : 'duplicates');
    } catch {
      if (!controller.signal.aborted) setPaging('error');
    } finally {
      if (moreRequest.current === controller) moreRequest.current = null;
    }
  }

  function edit(value) {
    setQuery(value);
    if (window.scrollY > 0 && window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 500px)').matches) window.scrollTo(0, 0);
    window.history.replaceState(null, '', value.trim() ? '/kindle?q=' + encodeURIComponent(value.trim()) : '/kindle');
  }
  const loading = result?.term !== term;
  return (
    <main className={term ? 'bl-searching' : undefined}>
      <section className="bl-meadow">
        <div className="bl-search">
          <h1>Welcome back, <em>Prayushi</em></h1>
          <form role="search" onSubmit={event => { event.preventDefault(); input.current.blur(); }}>
            <Magnifier aria-hidden="true" />
            <input ref={input} id="bl-query" enterKeyHint="search" autoCapitalize="none" aria-label="Search by title, author or ISBN" type="search" placeholder="Search here by title or author"
              maxLength={180} autoComplete="off" value={query} onChange={e => edit(e.target.value)} />
            {query && <button type="button" className="bl-icon" onClick={() => { edit(''); input.current.focus({ preventScroll: true }); }} aria-label="Clear search"><X /></button>}
          </form>
          {!term && <SendEpub />}
        </div>
      </section>
      <div className="bl-content bl-shelves">
        {!term ? <>
          <Row title="Reader favorites" items={books.filter(b => !b.gutenbergId)} />
          {fiction.length > 1 && <Row title="Free fiction" items={fiction} />}
          <Row title="Free classics" items={books.filter(b => b.gutenbergId)} />
        </> :
          <section className="bl-results" aria-busy={loading || paging === 'loading'}>
            <h2 role="status">{loading ? 'Searching…' : result.books.length ? 'Search results' :
              result.degraded ? 'Search is taking a break' : 'No matches found'}</h2>
            {loading ? <div className="bl-grid" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <i className="bl-placeholder" key={i} />)}</div> : <>
              {result.degraded && <p>Some book catalogs didn’t respond. <button onClick={() => { setResult(null); setRetry(retry + 1); }}>Try again</button></p>}
              {!result.books.length && !result.degraded && <p>Check the spelling or try a few words from the title or the author’s name.</p>}
              <div className="bl-grid bl-enter" key={term}>{result.books.map(book => <BookCard key={book.id} book={book} />)}</div>
              {result.nextOffset != null && <div className="bl-more">
                {paging === 'error' && <p role="status">Couldn’t load more books. Your results are still here.</p>}
                {paging === 'duplicates' && <p role="status">Those books were already in the list.</p>}
                <button type="button" className="bl-action" onClick={showMore} disabled={paging === 'loading'}>
                  {paging === 'loading' ? 'Looking for more…' : paging === 'error' ? 'Try again' : 'Show more books'}
                </button>
              </div>}
            </>}
          </section>}
      </div>
    </main>
  );
}
