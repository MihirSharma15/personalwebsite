'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import { count, errorFor, normalize, MAX_FILE } from '@/lib/carthing/schema';

async function upload(form, key, onRetry) {
  // A lost response can mean the server already accepted this exact photo.
  // Reuse both the payload and the key so the server returns its original receipt.
  for (let attempt = 0; ; attempt++) {
    let delay = 1;
    try {
      const res = await fetch('/api/carthing/v1/submissions', {
        method: 'POST',
        body: form,
        headers: { 'Idempotency-Key': key },
        signal: AbortSignal.timeout(30000),
      });
      const result = (await res.json().catch(() => null)) || {};
      delay = Number(res.headers.get('retry-after') || 1);
      const temporary = [408, 500, 502, 503, 504].includes(res.status) || (res.ok && !result.id);
      if (attempt || !temporary || result.error === 'paused' || !Number.isFinite(delay) || delay > 5)
        return { res, result };
    } catch (error) {
      if (attempt || !navigator.onLine) throw error;
    }
    onRetry();
    await new Promise((resolve) => setTimeout(resolve, Math.max(1, delay) * 1000));
  }
}

async function preview(file) {
  const heic = /hei[cf]/i.test(file.type + file.name);
  if (!heic && !/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error('Choose a still JPEG, PNG or WebP.');
  if (file.size > 32 * 1024 * 1024) throw Error('Choose a photo smaller than 32 MB.');
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h || w * h > 64000000) throw Error();
    // Preserve original still formats within bounds. Larger phone shots and
    // supported HEIC files are flattened and downscaled before transfer.
    if (!heic && file.size <= MAX_FILE && w * h <= 16000000) return file;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / w, 960 / h);
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#09080d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const result = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!result || result.size > MAX_FILE) throw Error();
    return result;
  } catch {
    throw Error(
      heic
        ? 'This browser can’t open HEIC. Export it as a JPEG in Photos and choose it again.'
        : 'Couldn’t open that photo. Try a smaller JPEG, PNG or WebP.',
    );
  } finally {
    URL.revokeObjectURL(src);
  }
}

function Receipt({ id, restart }) {
  const [copied, setCopied] = useState(false);
  const heading = useRef(null);
  useEffect(() => {
    heading.current.focus();
  }, []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      setCopied('manual');
    }
  }
  return (
    <div className="drop-receipt" role="status">
      <Check size={34} aria-hidden="true" />
      <h2 ref={heading} tabIndex={-1}>
        Photo received
      </h2>
      <p>
        If the frame is offline, it can pick up the newest photo when it reconnects within 24 hours. Your
        photo won’t join the album.
      </p>
      <strong>Your receipt</strong>
      <div className="drop-copy">
        <code>{id}</code>
        <button type="button" onClick={copy} aria-label="Copy receipt">
          {copied === true ? <Check /> : <Copy />}
        </button>
      </div>
      {copied && <span>{copied === true ? 'Copied' : 'Select the receipt to copy it.'}</span>}
      <a
        href={
          'mailto:mihirxsharma15@gmail.com?subject=Remove%20Photo%20Drop&body=Please%20remove%20submission%20' +
          id
        }
      >
        Request removal
      </a>
      <button className="drop-send" type="button" onClick={restart}>
        Send another photo <ImagePlus />
      </button>
    </div>
  );
}

export default function PhotoForm() {
  const [file, setFile] = useState(null);
  const [src, setSrc] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [permission, setPermission] = useState(false);
  const [errors, setErrors] = useState({});
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(false);
  const input = useRef(null),
    picker = useRef(null),
    key = useRef(null),
    lock = useRef(false);
  useEffect(() => {
    const url = file ? URL.createObjectURL(file) : '';
    setSrc(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  function edit(field) {
    key.current = null;
    setErrors((old) => ({ ...old, [field]: '', general: '' }));
  }
  async function choose(files) {
    if (!files?.length || lock.current) return;
    // Starting a replacement invalidates consent even if decoding fails.
    edit('photo');
    setFile(null);
    setPermission(false);
    if (files.length !== 1) {
      setErrors({ photo: 'Choose just one photo.' });
      return;
    }
    lock.current = true;
    setBusy('Preparing photo…');
    try {
      setFile(await preview(files[0]));
    } catch (e) {
      setErrors({ photo: e.message });
    } finally {
      setBusy('');
      lock.current = false;
    }
  }
  function clear() {
    edit('photo');
    setFile(null);
    setPermission(false);
    picker.current?.focus();
  }
  function restart() {
    clear();
    setName('');
    setMessage('');
    setPermission(false);
    setErrors({});
    setReceipt(null);
    requestAnimationFrame(() => picker.current?.focus());
  }
  async function send(e) {
    e.preventDefault();
    if (lock.current) return;
    const issues = {
      photo: !file && (errors.photo || 'Choose a photo first.'),
      name: errorFor('name', name),
      message: errorFor('message', message),
      permission: !permission && 'Confirm you have permission to share this photo.',
    };
    setErrors(issues);
    const first = Object.keys(issues).find((k) => issues[k]);
    if (first) {
      document.getElementById('drop-' + first)?.focus();
      return;
    }
    lock.current = true;
    setBusy('Sending photo…');
    try {
      const form = new FormData();
      form.set('photo', file, 'photo');
      form.set('name', name);
      form.set('message', message);
      form.set('permission', 'true');
      key.current ??= crypto.randomUUID();
      const { res, result } = await upload(form, key.current, () => setBusy('Retrying once…'));
      if (res.ok && result.id) {
        setReceipt(result.id);
        setFile(null);
        setName('');
        setMessage('');
        return;
      }
      const messages = {
        limited:
          'Too many photos. Try again in ' +
          Math.max(1, Math.ceil(Number(res.headers.get('retry-after')) / 60)) +
          ' min.',
        paused: 'Photo submissions are paused. Please try again later.',
        busy: 'The upload service is busy. Your photo is still selected. Try again in a moment.',
        retry: 'The server couldn’t confirm your upload. Your photo is still selected. Tap Send again.',
        malformed_form: 'The upload arrived incomplete. Try sending the photo again.',
        photo_required: 'The photo didn’t come through. Choose it again.',
        permission_required: 'Confirm you have permission to share this photo.',
        invalid_key: 'The upload ID was invalid. Choose your photo again to start a new upload.',
        invalid_photo: 'Choose a still JPEG, PNG or WebP under 16 megapixels.',
        changed_submission: 'This attempt changed. Edit a field before sending again.',
        invalid_text: 'Check the length and remove hidden characters.',
      };
      const reason =
        messages[result.error] ||
        (res.status === 413
          ? 'Choose a smaller photo.'
          : res.status === 429
            ? 'Too many attempts. Wait a few minutes and try again.'
            : 'No upload confirmation. Your photo is still selected. Tap Send again.');
      const reference = result.reference ? ' Reference ' + result.reference + '.' : '';
      setErrors({ [result.field || 'general']: reason + reference });
    } catch {
      setErrors({
        general: navigator.onLine
          ? 'No confirmation yet. Check your connection and tap Send again.'
          : 'You’re offline. Reconnect and tap Send again. Your photo is still selected.',
      });
    } finally {
      lock.current = false;
      setBusy('');
    }
  }
  if (receipt) return <Receipt id={receipt} restart={restart} />;
  function field(id, title, value, setValue, limit) {
    const Tag = id === 'name' ? 'input' : 'textarea';
    return (
      <div className="drop-field">
        <div>
          <label htmlFor={'drop-' + id}>
            {title}
            {id === 'message' && <small>Optional</small>}
          </label>
          <span className={count(value) > limit ? 'drop-error' : ''}>
            {count(value)} / {limit}
          </span>
        </div>
        <Tag
          id={'drop-' + id}
          value={value}
          autoComplete="off"
          required={id === 'name'}
          rows={id === 'message' ? 3 : undefined}
          placeholder={id === 'name' ? 'How should I know it’s you?' : 'Write a little note…'}
          aria-invalid={!!errors[id]}
          aria-describedby={id + '-error'}
          onChange={(e) => {
            edit(id);
            setValue(e.target.value);
          }}
        />
        <p className="drop-error" id={id + '-error'} role="alert">
          {errors[id]}
        </p>
      </div>
    );
  }
  return (
    <form id="send-photo" onSubmit={send} noValidate>
      <fieldset
        disabled={!!busy}
        className="drop-preview"
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          choose(e.dataTransfer.files);
        }}
      >
        <input
          type="file"
          hidden
          ref={input}
          accept="image/jpeg,image/webp,image/png,image/heic,image/heif,.heic,.heif"
          onChange={(e) => {
            choose(e.target.files);
            e.target.value = '';
          }}
        />
        <div className={'drop-device' + (drag ? ' dragging' : '')}>
          <div className="drop-glass">
            <button
              id="drop-photo"
              ref={picker}
              type="button"
              onClick={() => input.current.click()}
              aria-label={file ? 'Replace photo' : 'Choose a photo'}
              aria-describedby="photo-error"
            >
              {src ? (
                <img
                  src={src}
                  alt="Your photo as it will fit on the frame"
                  onLoad={({ currentTarget: photo }) => {
                    photo.dataset.wide = String(photo.naturalWidth / photo.naturalHeight >= 5 / 3);
                  }}
                />
              ) : (
                <span>
                  <ImagePlus size={22} strokeWidth={1.8} />
                  Choose a photo
                </span>
              )}
            </button>
            {src && (name || message) && (
              <div className="drop-caption">
                <b>From {normalize(name) || 'you'}</b>
                {normalize(message) && <span>{normalize(message)}</span>}
              </div>
            )}
          </div>
          <i aria-hidden="true" />
        </div>
        <div className="drop-toolbar">
          {file ? (
            <>
              <button type="button" onClick={() => input.current.click()}>
                <RefreshCw /> Replace
              </button>
              <button type="button" onClick={clear}>
                <Trash2 /> Remove
              </button>
            </>
          ) : (
            <span>One photo · JPEG, PNG or WebP</span>
          )}
        </div>
        <p className="drop-error" role="alert" id="photo-error">
          {errors.photo}
        </p>
      </fieldset>
      <fieldset disabled={!!busy} className="drop-fields">
        {field('name', 'Your name', name, setName, 32)}
        {field('message', 'Message', message, setMessage, 120)}
        <label className="drop-permission">
          <input
            type="checkbox"
            id="drop-permission"
            required
            checked={permission}
            aria-describedby="permission-error"
            onChange={(e) => {
              edit('permission');
              setPermission(e.target.checked);
            }}
          />
          <span>
            I have permission to share this photo. Anyone nearby may see it right away, once. It won’t be
            saved to the album.
          </span>
        </label>
        <p className="drop-error" role="alert" id="permission-error">
          {errors.permission}
        </p>
        <button type="submit" className="drop-send">
          <span role="status">{busy || 'Send to frame'}</span>
          <ArrowUpRight size={21} />
        </button>
        <p role="alert" className="drop-error">
          {errors.general}
        </p>
      </fieldset>
    </form>
  );
}
