import { MAX_FILE } from '@/lib/carthing/schema';

export async function upload(form, key, onRetry) {
  // A lost response can mean the server already accepted this exact photo.
  // Reuse both the payload and the key so the server returns its original receipt.
  for (let attempt = 0; ; attempt++) {
    let delay = 1;
    try {
      const res = await fetch('/api/carthing/v1/submissions', {
        method: 'POST',
        body: form,
        headers: { 'Idempotency-Key': key, 'X-Frame-Playback': '24h' },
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

export async function preview(file) {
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
    if (!heic && file.size <= MAX_FILE && w * h <= 16000000) return { file, wide: w / h >= 5 / 3 };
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
    return { file: result, wide: canvas.width / canvas.height >= 5 / 3 };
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

export function rejection(res, result) {
  const messages = {
    limited:
      'Too many photos. Try again in ' +
      Math.max(1, Math.ceil(Number(res.headers.get('retry-after')) / 60)) +
      ' min.',
    paused: 'Photo submissions are paused. Please try again later.',
    busy: 'The upload service is busy. Your photo is still selected. Try again in a moment.',
    retry: 'The server couldn’t confirm your upload. Your photo is still selected.',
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
        : 'No upload confirmation. Your photo is still selected.');
  const reference = result.reference ? ' Reference ' + result.reference + '.' : '';
  return reason + reference;
}
