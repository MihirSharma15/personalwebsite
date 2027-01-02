'use client';

import { use, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowUpRight, Check, ChevronDown, CircleAlert, Download, FolderOpen, LoaderCircle, RefreshCw, Search, Send, Star, Upload, X } from 'lucide-react';
import { books, kindleEditions } from '@/lib/kindle/shelf';
import { decodeText } from '@/lib/kindle/metadata';
import { availabilityState, guestSearchUrl, isBookPage, rememberGuestReturn, takeGuestReturn } from '@/lib/kindle/guest-search';
import { Cover, LibraryContext, SaveButton } from '../Library';
import BookCheck from '../BookCheck';

const amazon = 'https://www.amazon.com/sendtokindle';
const epubType = 'application/epub+zip';
const emailLimit = 4_000_000;

function deliveryMethod(setup, file, localFile) {
  if (!setup || !file) return null;
  if (setup.requiresCode && !setup.shareOnly) return 'setup';
  if (setup.configured && !setup.shareOnly && file.size <= emailLimit) return 'email';
  try {
    if (navigator.share && navigator.canShare?.({ files: [file] })) return 'share';
  } catch { /* Amazon's upload page is available without native sharing. */ }
  return localFile ? 'amazon' : 'save';
}

function sendExplanation(state) {
  switch (state) {
    case 'checking':
    case 'validating':
      return 'Checking if this book can be sent.';
    case 'expired':
      return 'This copy expired. Tap “Look again” to get a fresh copy.';
    case 'limit':
      return 'The download limit has been reached. Try again later.';
    default:
      return 'This book isn’t available to send to Kindle.';
  }
}

function EpubHelp({ author, href, importing, retryable, onOpen, onPick }) {
  return (
    <details className="bl-epub-help" key={importing ? 'import' : 'search'}>
      <summary>How it works <ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="bl-instructions">
        <ol>
          <li>Open Z-Library in a new tab. Complete any browser check there.</li>
          <li>Look for <b>{author}</b> and the <b>EPUB</b> format. If available, tap <b>Download</b>.</li>
          <li>Come back here, tap <b>Choose EPUB</b> and pick the file from Downloads. Once it’s checked, tap <b>Send to Kindle</b>.</li>
        </ol>
        {importing || retryable
          ? <a href={href} target="_blank" rel="noopener noreferrer" onClick={onOpen}>Open Z-Library{importing && ' again'} <ArrowUpRight size={16} /></a>
          : <button type="button" onClick={onPick}>I already have the EPUB</button>}
      </div>
    </details>
  );
}

function Delivery({ book, setKindleUrl }) {
  const { setup, showSetup, closeSetup, bookActions, setSetup } = useContext(LibraryContext);
  const [state, setState] = useState('checking');
  const [copy, setCopy] = useState(null);
  const { file, localFile, source } = copy || {};
  const [report, setReport] = useState(null);
  const [shareResult, setShareResult] = useState(null);
  const [error, setError] = useState('');
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [listing, setListing] = useState({ state: 'search' });
  const picker = useRef(null);
  const dialogPicker = useRef(null);
  const importing = ['returning', 'incomplete', 'invalid', 'large', 'readFailed'].includes(state);
  const inactive = importing || ['expired', 'sent', 'validating'].includes(state);
  const href = guestSearchUrl(book, listing);
  const canSend = Boolean(file && setup && state === 'ready' &&
    (report?.level === 'likely' || report?.level === 'uncertain'));
  const method = canSend ? deliveryMethod(setup, file, localFile) : null;
  const requiresCode = setup?.requiresCode;

  useEffect(() => {
    if (!noticeOpen) return;
    if (canSend && !error) {
      setNoticeOpen(false);
      return;
    }
    const timer = setTimeout(() => setNoticeOpen(false), 7000);
    function dismiss(event) {
      if (event.key === 'Escape') setNoticeOpen(false);
    }
    document.addEventListener('keydown', dismiss);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', dismiss);
    };
  }, [noticeOpen, state, canSend, error]);

  const inspect = useCallback(async (blob, { local = false, source, signal }) => {
    const { inspectLocalEpub, MAX_LOCAL_EPUB_BYTES } = await import('@/lib/kindle/local-epub');
    if (signal?.aborted) return;
    if (blob.size > MAX_LOCAL_EPUB_BYTES) return setState('large');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // The API has already checked the identity of automatic editions.
    // The same completeness checks run on every copy before any send action.
    const result = await inspectLocalEpub(bytes, local ? book : null, signal);
    if (signal?.aborted) return;
    setReport(result);
    if (result.level === 'invalid' || result.level === 'incomplete') return setState(result.level);
    setCopy({
      file: new File([blob], book.title.replace(/[/\\]/g, '-') + '.epub', { type: epubType }),
      localFile: local,
      source: local ? 'Your device' : source || 'Unknown'
    });
    setState('ready');
  }, [book]);

  const receive = useCallback(async (response, signal) => {
    if (!response.ok || response.headers.get('content-type') !== epubType) throw new Error();
    const blob = await response.blob();
    if (signal.aborted) return;
    const length = response.headers.get('x-book-length');
    if (!blob.size || (length && blob.size !== Number(length))) throw new Error();
    await inspect(blob, { source: response.headers.get('x-book-source')?.trim(), signal });
  }, [inspect]);

  useEffect(() => {
    if (!file || state === 'sending') return;
    const timer = setTimeout(() => {
      setCopy(null);
      setReport(null);
      setShareResult(null);
      setError('');
      setState(localFile ? 'returning' : 'expired');
    }, 15 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [file, localFile, state === 'sending']);

  useEffect(() => {
    // After pairing, re-check an open book against the reader's collection.
    if (file || inactive || requiresCode == null) return;
    const controller = new AbortController();
    async function prepare() {
      if (takeGuestReturn(book.id)) {
        setState('returning');
        return;
      }
      setState('checking');
      try {
        const { title, author, isbn, gutenbergId } = book;
        const response = await fetch('/api/kindle/epub', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, author, isbn, gutenbergId, includeEdition: true, includeHandoff: true }),
          signal: controller.signal
        });
        if (controller.signal.aborted) return;
        if (response.status === 404) return setState('missing');
        if (response.ok && response.headers.get('content-type')?.startsWith('application/json')) {
          const result = await response.json();
          if (controller.signal.aborted) return;
          if (result.found !== false) throw new Error();
          setKindleUrl(result.kindleUrl || null);
          setListing(result.handoff || { state: 'search' });
          setState(availabilityState(book, result));
          return;
        }
        await receive(response, controller.signal);
      } catch {
        if (!controller.signal.aborted) {
          // Even a network interruption needn't strand a reader with an EPUB.
          setListing({ state: 'search' });
          setState('fallback');
        }
      }
    }
    const start = setTimeout(prepare, 50);
    return () => { clearTimeout(start); controller.abort(); };
  }, [book, file, retry, inactive, setKindleUrl, receive, requiresCode]);

  function openListing() {
    rememberGuestReturn(book.id);
    setNoticeOpen(false);
    // Leave the link in place until the browser has opened the new tab.
    setTimeout(() => setState('returning'), 0);
  }

  async function choose(event) {
    const upload = event.target.files[0];
    if (!upload) return;
    takeGuestReturn(book.id);
    event.target.value = '';
    closeSetup();
    setNoticeOpen(false);
    setError('');
    setReport(null);
    setCopy(null);
    setShareResult(null);
    setState('validating');
    try {
      await inspect(upload, { local: true });
    } catch { setState('readFailed'); }
  }

  async function send() {
    if (state === 'sending' || state === 'sent') return;
    // Keep the unavailable button focusable so a tap or keypress can explain why.
    if (!canSend) return setNoticeOpen(true);
    setNoticeOpen(false);
    if (method === 'setup') return showSetup();
    if (method === 'share') {
      try {
        await navigator.share({ files: [file], title: book.title });
        setShareResult('shared');
      } catch (error) {
        if (error.name === 'AbortError') setShareResult('closed');
        else setState(localFile ? 'amazon' : 'save');
      }
      return;
    }
    if (method !== 'email') return;
    const data = new FormData();
    data.append('title', book.title);
    data.append('file', file);
    setError('');
    setState('sending');
    try {
      const response = await fetch('/api/kindle/send', { method: 'POST', body: data });
      if (response.status === 401) {
        setSetup({ ...setup, requiresCode: true });
        showSetup();
        setState('ready');
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.sent) throw new Error(result.error);
      setCopy(null);
      setReport(null);
      setState('sent');
    } catch {
      setState('ready');
      setError('Couldn’t confirm delivery. Check your Kindle before trying again.');
      setNoticeOpen(true);
    }
  }

  function download() {
    const href = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = href;
    a.download = file.name;
    a.click();
    setState('amazon');
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  const checking = state === 'checking' || state === 'validating';
  const retryable = state === 'fallback';
  const discover = state === 'discover';
  const matched = listing.state === 'matched' && isBookPage(listing.path);
  const step = method || state;
  const pick = () => picker.current?.click();
  const amazonLink = <a href={amazon} target="_blank" rel="noopener noreferrer">Amazon’s Send to Kindle <ArrowUpRight size={15} /></a>;
  const shareHint = shareResult === 'closed'
    ? <>Can’t find Kindle? {localFile ? amazonLink : <button onClick={() => setState('save')}>Use Amazon instead</button>}</>
    : shareResult === 'shared'
      ? 'Finish in the Kindle app, then sync your Kindle over Wi-Fi.'
      : 'Choose Kindle in the share menu, then tap Send.';
  const accept = '.epub,application/epub+zip';

  return (
    <div className="bl-delivery">
      <input hidden ref={picker} type="file" accept={accept} onChange={choose} />
      <div aria-live="polite" aria-atomic="true">
        {report && report.level !== 'invalid' && <BookCheck report={report} />}
      </div>
      <div className="bl-next-step" key={discover ? 'find' : importing ? 'pick' : step}>
        {retryable ? (
          <button type="button" className="bl-action" onClick={() => setRetry(n => n + 1)}>
            <RefreshCw /> Check again
          </button>
        ) : discover && href ? (
          <a className="bl-action" href={href} target="_blank" rel="noopener noreferrer" onClick={openListing}>
            {matched ? <><Download /> Download EPUB</> : <><Search /> Find EPUB</>}
            <ArrowUpRight className="bl-new-tab" aria-hidden="true" />
          </a>
        ) : importing ? (
          <button type="button" className="bl-action" onClick={pick}>
            <FolderOpen /> {state === 'returning' ? 'Choose EPUB' : 'Choose another EPUB'}
          </button>
        ) : step === 'amazon' ? (
          <a className="bl-action" href={amazon} target="_blank" rel="noopener noreferrer" aria-describedby="bl-epub-source">
            <Send /> Send to Kindle <ArrowUpRight className="bl-new-tab" aria-hidden="true" />
          </a>
        ) : step === 'save' ? (
          <button type="button" className="bl-action" onClick={download} aria-describedby="bl-epub-source"><Download /> Save EPUB</button>
        ) : state !== 'sent' && (
          <button type="button" className="bl-action" aria-disabled={!canSend}
            aria-describedby={file ? 'bl-epub-source' : undefined}
            disabled={state === 'sending' || checking} onClick={send}>
            {checking || state === 'sending' ? <><LoaderCircle className="bl-spin"/> {{
              checking: 'Checking availability…', validating: 'Checking your EPUB…', sending: 'Sending…'
            }[state]}</> : <><Send /> Send to Kindle</>}
          </button>
        )}
        {file && <p className="bl-source" id="bl-epub-source">Source <span aria-hidden="true">·</span> <b>{source}</b></p>}
      </div>
      {noticeOpen && (!canSend || error) && <div className="bl-send-notice bl-enter">
        <CircleAlert size={20} aria-hidden="true" />
        <p role="alert">{error || sendExplanation(state)}</p>
        <button type="button" className="bl-icon" aria-label="Dismiss message" onClick={() => setNoticeOpen(false)}><X /></button>
      </div>}
      <div role="status" aria-live={error ? 'off' : 'polite'}>
        {(!noticeOpen && error) || ({
          expired: <>The temporary copy expired. <button onClick={() => setState('checking')}>Look again</button></>,
          setup: 'Connect your browser to send by email.',
          email: 'Ready to send',
          share: shareHint,
          discover: listing.state === 'verify'
            ? 'Complete the check on Z-Library, then come back with your EPUB.'
            : matched ? 'Save the EPUB on Z-Library, then return here.' : 'No ready EPUB found. You can search Z-Library in a new tab.',
          returning: 'Choose the .epub file you saved in Downloads.',
          missing: <>No matching EPUB found. <button onClick={pick}>Choose your own file</button></>,
          sent: <><strong><Check size={18} /> Sent to Amazon</strong>Connect your Kindle to Wi-Fi and sync. If the book doesn’t appear, check your email for a confirmation from Amazon.</>,
          invalid: report?.reason === 'identity' ? 'The title or author doesn’t match this book.'
            : report?.reason === 'damaged' ? 'This file may be damaged. Choose a fresh copy.'
            : 'We couldn’t read this book. Choose an unprotected EPUB.',
          readFailed: 'We couldn’t read that file. Choose it again from Downloads.',
          limit: <>Download limit reached. <button onClick={pick}>Choose your own EPUB</button></>,
          large: <>This file is over 25 MB. You can upload it to {amazonLink}.</>,
          fallback: <>We couldn’t finish checking for an EPUB. <button onClick={pick}>Choose your own file</button></>,
          save: 'Save the EPUB first. Then you can send it through Amazon.',
          amazon: <>On Amazon, select the EPUB from Downloads and tap Send.{' '}
            {!localFile && <button onClick={download}>Save again</button>}</>
        })[step]}
      </div>
      {(discover || importing || retryable) && href && <EpubHelp author={book.author} href={href}
        importing={importing} retryable={retryable} onOpen={openListing} onPick={pick} />}
      {bookActions && (!file || report?.level === 'uncertain') && !checking &&
        !['sent', 'sending'].includes(state) && createPortal(<>
        <input hidden ref={dialogPicker} type="file" accept={accept} onChange={choose} />
        <button type="button" className="bl-upload" onClick={() => dialogPicker.current?.click()}><Upload size={17}/> Choose an EPUB</button>
      </>, bookActions)}
    </div>
  );
}

function Book({ book }) {
  const [expanded, setExpanded] = useState(false);
  const [kindleUrl, setKindleUrl] = useState(null);
  // Previously saved books may still contain escaped characters.
  const description = decodeText(book.description || '');
  const q = encodeURIComponent(book.title + ' ' + book.author);
  const goodreads = book.goodreadsId ? 'https://www.goodreads.com/book/show/' + book.goodreadsId : 'https://www.goodreads.com/search?q=' + q;
  const publisherPage = book.publisherPage?.startsWith('https://giganotosaurus.org/') && book.publisherPage;
  const store = book.kindleAsin ? 'https://www.amazon.com/dp/' + book.kindleAsin : kindleUrl;
  return (
    <article className="bl-detail bl-enter">
      <Cover book={book} />
      <div>
        <div className="bl-title">
          <h1>{book.title}</h1>
          <SaveButton book={book} />
        </div>
        <p className="bl-author">{[book.author, ...(book.coauthors || [])].join(' & ')}</p>
        <div className="bl-meta">
          {book.rating && <span><Star size={16} fill="currentColor" /> {book.rating} on Goodreads</span>}
          {book.year && <span>{book.year}</span>}
          {book.story && <span>Short fiction</span>}
          {book.pages && <span>{book.pages} pages</span>}
        </div>
        {description && <p className="bl-summary">
          {expanded || description.length <= 360 ? description : description.slice(0, 360).replace(/\s+\S*$/, '') + '…'}
          {description.length > 360 && <> <button onClick={() => setExpanded(!expanded)}>{expanded ? 'Less' : 'More'}</button></>}
        </p>}
        <p className="bl-external">
          <a href={goodreads} target="_blank" rel="noreferrer">Goodreads <ArrowUpRight /></a>
          {publisherPage ?
            <a href={publisherPage} target="_blank" rel="noreferrer">Read online <ArrowUpRight /></a> :
            <a href={store || 'https://www.amazon.com/s?i=digital-text&k=' + q} target="_blank" rel="noreferrer">
              {store ? 'Kindle store' : 'Amazon'} <ArrowUpRight />
            </a>}
        </p>
        <Delivery book={book} setKindleUrl={setKindleUrl} />
      </div>
    </article>
  );
}

export default function Details({ params }) {
  const { id } = use(params);
  const query = useSearchParams();
  const [book, setBook] = useState(null);
  const [from, setFrom] = useState('/kindle');
  const [failed, setFailed] = useState(false);
  const title = query.get('title');
  const author = query.get('author');
  useEffect(() => {
    let last;
    try { last = JSON.parse(sessionStorage.getItem('bookleaf:last')); } catch {}
    if (last?.book?.id === id) {
      if (/^\/kindle(\?|$|\/saved$)/.test(last.from)) setFrom(last.from);
      setBook(last.book);
      return;
    }
    const local = books.find(b => b.id === id) || kindleEditions.find(b => b.id === id);
    if (local) return setBook(local);
    if (!title) return setFailed(true);
    const controller = new AbortController();
    fetch('/api/kindle/search?q=' + encodeURIComponent(title.slice(0, 180)), { signal: controller.signal })
      .then(res => res.json()).then(({ books }) => {
        const match = books.find(b => b.id === id) || books.find(b => b.title === title && b.author === author);
        if (match) setBook(match);
        else setFailed(true);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, title, author]);

  return (
    <main className="bl-content bl-book">
      <Link href={from} replace className="bl-back"><ArrowLeft /> Back to {from === '/kindle/saved' ? 'saved books' : 'search'}</Link>
      {book ? <Book book={book} key={book.id} /> : <p role="status">
        {failed ? 'We couldn’t find this book. Try searching for it again.' : 'Opening book…'}
      </p>}
    </main>
  );
}
