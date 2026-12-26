'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bookmark, Check, Search, Tablet, X } from 'lucide-react';

export const LibraryContext = createContext(null);

// Only metadata and scroll offsets survive a trip to a book. The EPUB stays
// in the detail view and is released when that view unmounts.
function rememberPosition(browse) {
  const url = location.pathname + location.search;
  browse.current.positions[location.pathname] = {
    url, top: window.scrollY,
    rows: Array.from(document.querySelectorAll('.bl-row'), row => row.scrollLeft)
  };
  return url;
}

export function useReadingPosition() {
  const { browse } = useContext(LibraryContext);
  useLayoutEffect(() => {
    const position = browse.current.positions[location.pathname];
    if (!position || position.url !== location.pathname + location.search) return;
    const frame = requestAnimationFrame(() => {
      delete browse.current.positions[location.pathname];
      document.querySelectorAll('.bl-row').forEach((row, i) => {
        row.scrollTo({ left: position.rows[i] || 0, behavior: 'instant' });
      });
      window.scrollTo({ top: position.top, behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [browse]);
}

function Logo() {
  return (
    <Link href="/kindle" className="bl-logo" aria-label="JijaReads home">
      <svg width="40" height="38" viewBox="0 0 40 38" aria-hidden="true" fill="currentColor">
        <path d="M19 32C15 26 9 25 1 24V10c8 1 15 5 18 12zM21 32c4-6 10-7 18-8V10c-8 1-15 5-18 12z"/>
        <path d="M2 27c7 .3 13 2.3 17 7-6-2.5-10-3.6-17-3.8zm36 0c-7 .3-13 2.3-17 7 6-2.5 10-3.6 17-3.8z"/>
        <path fill="#809660" d="M20 17C17 9 21 4 30 1c-.3 9-4 13-10 16ZM17 15c-6-1-9-5-10-11 7 1 10 5 10 11Z"/>
      </svg>
      JijaReads
    </Link>
  );
}

function Setup({ setup, close, setSetup, bookActionsRef }) {
  const dialog = useRef(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { dialog.current.showModal(); }, []);
  async function pair(e) {
    e.preventDefault();
    setMessage('');
    setBusy(true);
    try {
      const res = await fetch('/api/kindle/setup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: e.target.code.value.trim() })
      });
      const data = await res.json();
      if (!res.ok) setMessage(data.error);
      else setSetup(data);
    } catch { setMessage('Couldn’t connect. Please try again.'); }
    finally { setBusy(false); }
  }
  return (
    <dialog ref={dialog} className="bl-dialog" aria-labelledby="bl-device-title" onClose={close}
      onClick={e => { if (e.target === e.currentTarget) dialog.current.close(); }}>
      <div>
        <button className="bl-icon bl-close" aria-label="Close" onClick={() => dialog.current.close()}><X /></button>
        <Tablet size={32} />
        <h2 id="bl-device-title">My Kindle</h2>
        {!setup ? <p>Checking your connection…</p> : setup.failed ?
          <p>Couldn’t check your connection. Refresh the page to try again.</p> : !setup.configured ? <>
          <p>One-tap delivery needs an approved email address and your Kindle’s setup code. Ask the site owner to finish setup first.</p>
          <p>For now, save the EPUB and upload it to <a href="https://www.amazon.com/sendtokindle" target="_blank" rel="noopener noreferrer">Amazon’s Send to Kindle</a>.</p>
        </> : setup.requiresCode ? (
          <form onSubmit={pair}>
            <p>Enter your JijaReads setup code once to send books from this browser.</p>
            <input required type="password" name="code" autoComplete="off" placeholder="Setup code" aria-label="Setup code" maxLength={128}/>
            {message && <p role="alert">{message}</p>}
            <button className="bl-action" disabled={busy}>{busy ? 'Connecting…' : 'Connect Kindle'}</button>
          </form>
        ) : setup.shareOnly ? <>
          <p><Check size={18}/> This browser is paired.</p>
          <p>Sign in to the Kindle app on your phone with the same Amazon account as your Kindle.</p>
          <p>Tap <b>Send to Kindle</b> on a ready book, choose <b>Kindle</b> in the share menu and confirm. Sync your Kindle over Wi-Fi.</p>
        </> : <>
          <p><Check size={18}/> This browser is ready to send books.</p>
          <p>Keep your Kindle connected to Wi-Fi. Amazon may ask you to confirm delivery by email.</p>
        </>}
        <div className="bl-book-actions" ref={bookActionsRef} />
        {setup?.configured && !setup.requiresCode && <button className="bl-action" onClick={close}>Done</button>}
      </div>
    </dialog>
  );
}

export default function Library({ children }) {
  const pathname = usePathname();
  const browse = useRef({ positions: {} });
  const searchUrl = browse.current.positions['/kindle']?.url || '/kindle';
  const [saved, setSaved] = useState([]);
  const [setup, setSetup] = useState(null);
  const [open, setOpen] = useState(false);
  const [bookActions, setBookActions] = useState(null);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    try { setSaved(JSON.parse(localStorage.getItem('bookleaf:saved') || '[]')); } catch {}
    fetch('/api/kindle/setup', { cache: 'no-store' }).then(async res => {
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (typeof data.requiresCode !== 'boolean') throw new Error();
      setSetup(data);
    }).catch(() => setSetup({ failed: true }));
  }, []);

  function toggle(book) {
    const next = saved.some(b => b.id === book.id) ? saved.filter(b => b.id !== book.id) : [book, ...saved];
    setSaved(next);
    try { localStorage.setItem('bookleaf:saved', JSON.stringify(next)); }
    catch { setSaveFailed(true); }
  }
  const showSetup = useCallback(() => setOpen(true), []);
  const closeSetup = () => setOpen(false);
  function openSearch(event) {
    if (pathname === '/kindle') {
      event.preventDefault();
      window.scrollTo(0, 0);
      document.getElementById('bl-query')?.focus({ preventScroll: true });
    }
  }
  return (
    <LibraryContext.Provider value={{ saved, toggle, setup, setSetup, showSetup, closeSetup, bookActions, browse, searchUrl }}>
      <div className="bl">
        <header className={'bl-header' + (pathname === '/kindle' ? ' bl-home' : '')}>
          <div className="bl-bar">
            <Logo />
            <nav aria-label="Books">
              <Link className="bl-find" href={searchUrl} onClick={openSearch}
                aria-current={pathname === '/kindle' ? 'page' : undefined}><Search />Search</Link>
              <Link href="/kindle/saved" onClick={() => {
                if (pathname === '/kindle') rememberPosition(browse);
                if (pathname === '/kindle/saved') window.scrollTo(0, 0);
              }} aria-current={pathname === '/kindle/saved' ? 'page' : undefined}><Bookmark />Saved</Link>
              <button onClick={showSetup} aria-haspopup="dialog" aria-expanded={open}><Tablet />My Kindle</button>
            </nav>
          </div>
        </header>
        {children}
        {open && <Setup setup={setup} setSetup={setSetup} close={closeSetup} bookActionsRef={setBookActions} />}
        {saveFailed && <p className="bl-notice" role="status">Saved for this visit only. Browser storage is full or unavailable.</p>}
      </div>
    </LibraryContext.Provider>
  );
}

export function SaveButton({ book }) {
  const { saved, toggle } = useContext(LibraryContext);
  const active = saved.some(b => b.id === book.id);
  return (
    <button className="bl-icon bl-save" onClick={() => toggle(book)} aria-pressed={active}
      aria-label={active ? 'Remove ' + book.title + ' from saved books' : 'Save ' + book.title}>
      <Bookmark fill={active ? 'currentColor' : 'none'} />
    </button>
  );
}

export function Cover({ book }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="bl-cover">
      {book.cover && !failed ?
        <img src={book.cover} loading="lazy" referrerPolicy="no-referrer" alt="" onError={() => setFailed(true)} /> :
        <span aria-hidden="true">{book.title}<small>{book.author}</small></span>}
    </span>
  );
}

export function BookCard({ book }) {
  const { browse } = useContext(LibraryContext);
  const detail = book.story ? 'Short fiction' : book.year;
  const params = new URLSearchParams({ title: book.title, author: book.author });
  function remember() {
    const from = rememberPosition(browse);
    try {
      sessionStorage.setItem('bookleaf:last', JSON.stringify({ book, from }));
    } catch {}
  }
  return (
    <article className="bl-card">
      <Link href={'/kindle/' + book.id + '?' + params} onClick={remember} prefetch={false}>
        <Cover book={book} />
        <div className="bl-caption">
          <h3>{book.title}</h3>
          <p>{[book.author, ...(book.coauthors || [])].join(' & ')}</p>
          {(book.free || detail) && <small>{detail}{book.free && <strong>{detail && ' · '}Free EPUB</strong>}</small>}
        </div>
      </Link>
      <SaveButton book={book} />
    </article>
  );
}
