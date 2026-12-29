'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Copy, Info, X } from 'lucide-react';
import { count, errorFor } from '@/lib/carthing/schema';
import { preview, rejection, upload } from './upload';
import CarThing from './CarThing';

const steps = ['Photo', 'Message', 'Status'];

function InfoDialog({ ref, id, title, children }) {
  return (
    <dialog
      ref={ref}
      id={id}
      aria-labelledby={id + '-title'}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div>
        <button type="button" aria-label="Close" onClick={() => ref.current.close()}>
          <X size={20} />
        </button>
        <h2 id={id + '-title'}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

function Receipt({ id, restart }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      setCopied('manual');
    }
  }
  return (
    <div className="drop-result">
      <h2 id="drop-outcome">Photo received</h2>
      <p>Your photo is in line. If my frame is offline, it can wait up to 24 hours for delivery.</p>
      <button type="button" className="drop-send" onClick={restart}>
        Send another photo <ArrowRight size={18} aria-hidden="true" />
      </button>
      <details className="drop-receipt">
        <summary>View receipt</summary>
        <div>
          <code>{id}</code>
          <button type="button" onClick={copy} aria-label="Copy receipt">
            {copied === true ? <Check size={16} /> : <Copy size={16} />}
          </button>
        </div>
        <span role="status">
          {copied === true ? 'Copied' : copied === 'manual' ? 'Select the receipt to copy it.' : ''}
        </span>
        <a
          href={
            'mailto:mihirxsharma15@gmail.com?subject=Picture%20Frame%20photo%20removal&body=Please%20remove%20submission%20' +
            id
          }
        >
          Request removal
        </a>
      </details>
    </div>
  );
}

export default function PhotoForm({ story, children }) {
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState({});
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(false);
  const input = useRef(null),
    picker = useRef(null),
    device = useRef(null),
    tabs = useRef(null);
  const dialog = useRef(null),
    notice = useRef(null),
    key = useRef(null),
    lock = useRef(false),
    origin = useRef(null);

  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.src);
    },
    [photo],
  );

  // Keep the device mounted. Animate from its old bounds to its new layout
  // instead of interpolating the form height as the phone keyboard changes.
  function move(next, focusTab = false) {
    origin.current = {
      device: device.current.getBoundingClientRect(),
      tabs: tabs.current.getBoundingClientRect(),
      focusTab,
    };
    setStep(next);
  }

  useLayoutEffect(() => {
    const from = origin.current;
    if (!from) return;
    origin.current = null;
    const tab = tabs.current.children[step];
    const focus = from.focusTab
      ? tab
      : [picker.current, document.getElementById('drop-name'), document.getElementById('drop-panel-2')][step];
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo({ top: 0, behavior: 'instant' });
    for (const [node, old] of [
      [device.current, from.device],
      [tabs.current, from.tabs],
    ]) {
      node
        .getAnimations()
        .find((animation) => animation.id === 'drop-move')
        ?.cancel();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) continue;
      const rect = node.getBoundingClientRect();
      const x = old.left - rect.left,
        y = old.top - rect.top,
        scale = old.width / rect.width;
      node.animate(
        [{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' }, { transform: 'none' }],
        { id: 'drop-move', duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)' },
      );
    }
    // Do not throw a keyboard over the preview as the native picker closes.
    if (step === 1 && !from.focusTab && matchMedia('(pointer: coarse)').matches)
      document.getElementById('drop-panel-1').focus({ preventScroll: true });
    else focus?.focus({ preventScroll: true });
  }, [step, receipt]);

  function edit(field) {
    key.current = null;
    setErrors((old) => ({ ...old, [field]: '', general: '' }));
  }
  async function choose(files) {
    if (!files?.length || lock.current) return;
    key.current = null;
    setPhoto(null);
    setErrors({});
    lock.current = true;
    setBusy('Preparing…');
    try {
      if (files.length !== 1) throw Error('Choose just one photo.');
      const next = await preview(files[0]);
      setPhoto({ ...next, src: URL.createObjectURL(next.file) });
      if (step !== 1) move(1);
    } catch (error) {
      setErrors({ photo: error.message });
      if (step !== 0) move(0);
    } finally {
      lock.current = false;
      setBusy('');
    }
  }
  function clear() {
    setPhoto(null);
    setErrors({});
    key.current = null;
    picker.current?.focus();
  }
  function restart() {
    clear();
    setName('');
    setMessage('');
    setReceipt(null);
    move(0);
  }
  function fail(reason) {
    setErrors({ general: reason });
    if (step !== 2) move(2);
    else document.getElementById('drop-panel-2').focus();
  }
  async function send(e) {
    e.preventDefault();
    if (lock.current || receipt) return;
    if (!photo || step === 0) {
      if (photo) move(1);
      else picker.current?.click();
      return;
    }
    const issues = {
      name: errorFor('name', name),
      message: errorFor('message', message),
    };
    const first = Object.keys(issues).find((k) => issues[k]);
    if (first) {
      setErrors(issues);
      document.getElementById('drop-' + first)?.focus();
      return;
    }
    lock.current = true;
    setBusy('Sending…');
    try {
      // Only the Send and Try again buttons carry the permission field.
      const form = new FormData(e.currentTarget, e.nativeEvent.submitter);
      form.set('photo', photo.file, 'photo');
      form.set('name', name);
      form.set('message', message);
      key.current ??= crypto.randomUUID();
      const { res, result } = await upload(form, key.current, () => setBusy('Retrying once…'));
      if (!res.ok || !result.id) return fail(rejection(res, result));
      setReceipt(result.id);
      setPhoto(null);
      setName('');
      setMessage('');
      setErrors({});
      move(2);
    } catch {
      fail(
        navigator.onLine
          ? 'No confirmation yet. Check your connection and try again.'
          : 'You’re offline. Reconnect and try again. Your photo is still selected.',
      );
    } finally {
      lock.current = false;
      setBusy('');
    }
  }

  function field(id, label, value, update, limit) {
    const optional = id === 'message';
    const Tag = optional ? 'textarea' : 'input';
    return (
      <div className="drop-field">
        <label htmlFor={'drop-' + id}>
          {label}
          {optional && <small>Optional</small>}
        </label>
        <span className="drop-count" data-over={count(value) > limit}>
          {count(value)} / {limit}
        </span>
        <Tag
          id={'drop-' + id}
          value={value}
          autoComplete={optional ? 'off' : 'given-name'}
          required={!optional}
          rows={optional ? 2 : undefined}
          aria-invalid={!!errors[id]}
          aria-describedby={id + '-error'}
          onChange={(e) => {
            edit(id);
            update(e.target.value);
          }}
        />
        <p id={id + '-error'} className="drop-error" role="alert">
          {errors[id]}
        </p>
      </div>
    );
  }
  function enabled(i) {
    return !busy && !receipt && (i === 0 || (i === 1 && photo) || (i === 2 && errors.general));
  }
  function navigate(event) {
    const available = steps.map((_, i) => i).filter(enabled);
    if (available.length < 2) return;
    const pos = available.indexOf(step);
    const target = { ArrowLeft: pos - 1, ArrowRight: pos + 1, Home: 0, End: available.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    move(available[(target + available.length) % available.length], true);
  }
  const received = !!receipt;
  const canPick = !busy && !received && step !== 2;
  return (
    <>
      <form
        id="send-photo"
        data-step={step}
        onSubmit={send}
        noValidate
        onDragOver={(event) => {
          event.preventDefault();
          if (canPick && event.dataTransfer.types.includes('Files')) setDrag(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setDrag(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDrag(false);
          if (canPick) choose(event.dataTransfer.files);
        }}
      >
        <h1 className={step === 0 ? '' : 'drop-hidden'}>Send a photo to my frame</h1>
        <input
          ref={input}
          type="file"
          hidden
          accept="image/jpeg,image/webp,image/png,image/heic,image/heif,.heic,.heif"
          onChange={(e) => {
            choose(e.target.files);
            e.target.value = '';
          }}
        />
        <div ref={device} className={'drop-device' + (drag ? ' dragging' : '')}>
          <CarThing
            photo={photo}
            name={name}
            message={message}
            received={received}
            busy={busy}
            error={errors.photo}
            picker={picker}
            choose={() => input.current.click()}
          />
        </div>
        <div
          className="drop-tabs"
          ref={tabs}
          role="tablist"
          aria-label="Send a photo"
          onKeyDown={navigate}
          style={{ '--step': step }}
        >
          {steps.map((title, i) => (
            <button
              key={title}
              role="tab"
              id={'drop-tab-' + i}
              type="button"
              aria-selected={step === i}
              aria-controls={'drop-panel-' + i}
              tabIndex={step === i ? 0 : -1}
              disabled={i !== step && !enabled(i)}
              onClick={() => {
                if (i !== step) move(i, true);
              }}
            >
              {title}
            </button>
          ))}
        </div>
        <div id="drop-panel-0" role="tabpanel" aria-labelledby="drop-tab-0" hidden={step !== 0}>
          <p className="drop-error" role="alert" id="photo-error">
            {errors.photo}
          </p>
          {photo && step === 0 && (
            <div className="drop-actions">
              <button type="button" onClick={() => input.current.click()} disabled={!!busy}>
                Replace
              </button>
              <button type="button" onClick={clear} disabled={!!busy}>
                Remove
              </button>
              <button type="button" className="drop-link" onClick={() => move(1)}>
                Continue <ArrowRight size={16} />
              </button>
            </div>
          )}
        </div>
        <div id="drop-panel-1" role="tabpanel" aria-labelledby="drop-tab-1" hidden={step !== 1} tabIndex={-1}>
          {step === 1 && (
            <fieldset disabled={!!busy}>
              {field('name', 'Your name', name, setName, 32)}
              {field('message', 'Message', message, setMessage, 120)}
              <button
                type="button"
                className="drop-notice"
                aria-haspopup="dialog"
                aria-controls="before-send"
                aria-labelledby="notice-label"
                aria-describedby="notice-detail"
                onClick={() => notice.current.showModal()}
              >
                <Info size={16} aria-hidden="true" />
                <span id="notice-label">Before you send</span>
                <span id="notice-detail">
                  Only send photos you have permission to share. Your photo can reappear for 24 hours.
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button
                type="submit"
                name="permission"
                value="true"
                className="drop-send"
                aria-describedby="notice-detail"
              >
                <span aria-live="polite">{busy || 'Send photo'}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </fieldset>
          )}
        </div>
        <div
          id="drop-panel-2"
          role="tabpanel"
          aria-labelledby="drop-tab-2"
          aria-describedby="drop-outcome"
          tabIndex={-1}
          hidden={step !== 2}
        >
          {step === 2 &&
            (receipt ? (
              <Receipt id={receipt} restart={restart} />
            ) : (
              <div className="drop-result">
                <h2 id="drop-outcome">Couldn’t send</h2>
                <p role="alert">{errors.general}</p>
                <button className="drop-send" type="submit" name="permission" value="true" disabled={!!busy}>
                  <span aria-live="polite">{busy || 'Try again'}</span>
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
                <button className="drop-link" type="button" disabled={!!busy} onClick={() => move(1)}>
                  Edit message
                </button>
              </div>
            ))}
        </div>
      </form>
      <footer className="drop-info">
        {step === 0 && (
          <details
            className="drop-story"
            onToggle={({ currentTarget }) => {
              if (!currentTarget.open) return;
              currentTarget.scrollIntoView({
                block: currentTarget.offsetHeight + 140 > window.innerHeight ? 'start' : 'nearest',
                behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
              });
            }}
          >
            <summary>
              What is this? <ChevronDown size={15} aria-hidden="true" />
            </summary>
            {story}
          </details>
        )}
        <button
          className="drop-about"
          type="button"
          aria-haspopup="dialog"
          aria-controls="about-drop"
          onClick={() => dialog.current.showModal()}
        >
          How it works
        </button>
      </footer>
      <InfoDialog ref={notice} id="before-send" title="Before you send">
        <p>
          Only send a photo you have permission to share. Anyone near my frame can see it, along with your
          name and message.
        </p>
        <p>Your photo gets two minutes unless I skip it. It can reappear for 24 hours after delivery.</p>
      </InfoDialog>
      <InfoDialog ref={dialog} id="about-drop" title="How it works">
        {children}
      </InfoDialog>
    </>
  );
}
