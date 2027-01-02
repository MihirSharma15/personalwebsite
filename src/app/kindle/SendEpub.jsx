'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, FolderOpen, LoaderCircle, Send, X } from 'lucide-react';
import { accept, amazon, canShareEpub, epubFile, shareEpub } from '@/lib/kindle/sharing';
import { kindleTitle } from '@/lib/kindle/metadata';
import BookCheck from './BookCheck';
import KindleFields, { shareHint } from './KindleFields';

async function checkFile(upload, signal) {
  const { inspectStandaloneEpub, MAX_LOCAL_EPUB_BYTES } = await import('@/lib/kindle/local-epub');
  if (upload.size > MAX_LOCAL_EPUB_BYTES) return { error: 'Choose an EPUB of 25 MB or less.' };
  signal.throwIfAborted();
  const bytes = new Uint8Array(await upload.arrayBuffer());
  const report = await inspectStandaloneEpub(bytes, signal);
  if (report.level === 'invalid') {
    return { error: report.reason === 'damaged'
      ? 'This file may be damaged. Try a fresh copy.'
      : 'We couldn’t read this file. Choose an unprotected EPUB.' };
  }
  const title = kindleTitle(report.mainTitle || report.title || upload.name);
  if (report.level !== 'likely' && report.level !== 'uncertain') return { title, report };

  // Share exactly the bytes we inspected, even if the original file changes.
  const file = epubFile(bytes, title);
  return { title, report, file, share: canShareEpub(file) };
}

export default function SendEpub() {
  const picker = useRef(null);
  const retryPicker = useRef(null);
  const dialog = useRef(null);
  const active = useRef(null);
  const [review, setReview] = useState(null);
  const [result, setResult] = useState('');
  const { title, report, file, share, error } = review || {};
  const useAmazon = !share || result === 'unavailable';

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!file) return;
    const timer = setTimeout(() => dialog.current?.close(), 15 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [file]);

  function reset() {
    active.current?.abort();
    setReview(null);
    setResult('');
  }

  async function choose(event) {
    const upload = event.target.files[0];
    if (!upload) return;
    event.target.value = '';
    reset();
    const controller = new AbortController();
    active.current = controller;
    if (!dialog.current.open) dialog.current.showModal();
    dialog.current.scrollTop = 0;
    try {
      const checked = await checkFile(upload, controller.signal);
      if (!controller.signal.aborted) setReview(checked);
    } catch {
      if (!controller.signal.aborted) setReview({ error: 'Couldn’t open the file. Try choosing it again.' });
    }
  }

  async function send() {
    const { signal } = active.current;
    setResult('sharing');
    const outcome = await shareEpub(file, title);
    if (!signal.aborted) setResult(outcome);
  }

  return <>
    <input type="file" ref={picker} hidden accept={accept} onChange={choose} />
    <button type="button" className="bl-action bl-direct" onClick={() => picker.current.click()}
      title="Choose an EPUB from this device" aria-haspopup="dialog">
      <Send aria-hidden="true" /> Send to Kindle
    </button>
    <dialog ref={dialog} className="bl-dialog bl-transfer" aria-labelledby="bl-transfer-title"
      onClose={reset} onClick={e => { if (e.target === e.currentTarget) dialog.current.close(); }}>
      <div>
        <button type="button" className="bl-icon bl-close" aria-label="Close" onClick={() => dialog.current.close()}><X /></button>
        <div aria-live="polite">
          <h2 id="bl-transfer-title">{title || (review ? 'Check your EPUB' : 'Checking your EPUB…')}</h2>
          {report?.author && <p className="bl-byline">{report.author}</p>}
          {report && <BookCheck report={report} />}
          {error && <p role="alert">{error}</p>}
        </div>
        {!review ? (
          <LoaderCircle className="bl-spin" aria-hidden="true" />
        ) : !file ? (
          <button type="button" className="bl-action" onClick={() => retryPicker.current.click()}>
            <FolderOpen aria-hidden="true" /> Choose another EPUB
          </button>
        ) : <>
          {useAmazon ? (
            <a className="bl-action" href={amazon} target="_blank" rel="noopener noreferrer">
              <Send aria-hidden="true" /> Send to Kindle <ArrowUpRight aria-hidden="true" />
            </a>
          ) : (
            <button type="button" className="bl-action" onClick={send} disabled={result === 'sharing'}>
              <Send aria-hidden="true" /> Send to Kindle
            </button>
          )}
          <p className="bl-source">Source <span aria-hidden="true">·</span> <b>Your device</b></p>
          <p role="status">{useAmazon
            ? 'On Amazon, choose the same EPUB from your device and tap Send.'
            : result === 'closed'
              ? <>Can’t find Kindle? <a href={amazon} target="_blank" rel="noopener noreferrer">Send through Amazon</a>.</>
              : result === 'shared'
                ? 'Finish in the Kindle app, then sync your Kindle over Wi-Fi.'
                : shareHint}</p>
          <KindleFields title={title} author={report.author} />
        </>}
        <input type="file" ref={retryPicker} hidden accept={accept} onChange={choose} />
      </div>
    </dialog>
  </>;
}
