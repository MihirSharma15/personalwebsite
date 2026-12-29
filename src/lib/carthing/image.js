import sharp from 'sharp';
import { Failure, MAX_FILE, MAX_JPEG } from './schema.js';

const invalid = () => new Failure(415, 'invalid_photo', 'photo');
function checkChunks(data, png) {
  for (let i = png ? 8 : 12; i + 8 <= data.length;) {
    const length = png ? data.readUInt32BE(i) : data.readUInt32LE(i + 4);
    const offset = i + (png ? 4 : 0);
    const tag = data.toString('latin1', offset, offset + 4);
    if (tag === 'acTL' || tag === 'ANIM' || tag === 'ANMF') throw invalid();
    i += length + (png ? 12 : 8 + (length % 2));
  }
}

let active = 0;
export async function prepare(data, owner = false) {
  if (!owner && data.length > MAX_FILE) throw new Failure(413, 'photo_too_large', 'photo');
  if (active >= 2) throw new Failure(503, 'busy', undefined, 3);
  active++;
  try {
    const signature = data.toString('hex', 0, 8);
    const format = signature.startsWith('ffd8ff')
      ? 'jpeg'
      : signature === '89504e470d0a1a0a'
        ? 'png'
        : data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP'
          ? 'webp'
          : null;
    if (!format) throw invalid();
    if (format !== 'jpeg') checkChunks(data, format === 'png');
    const pixels = owner ? 64000000 : 16000000;
    const source = sharp(data, { failOn: 'warning', limitInputPixels: pixels, sequentialRead: true });
    const meta = await source.metadata();
    if (
      meta.format !== format ||
      !meta.width ||
      !meta.height ||
      meta.width * meta.height > pixels ||
      (meta.pages || 1) !== 1 ||
      meta.delay?.length
    )
      throw invalid();
    // The Zero W shares a radio with Wi-Fi. Keep ordinary images at full
    // quality and shrink only expensive transfers on the interrupt path.
    const target = owner ? MAX_JPEG : 56 * 1024;
    for (const [width, height, quality] of [
      [800, 480, 84],
      [800, 480, 70],
      [800, 480, 62],
      [680, 408, 60],
      [560, 336, 48],
    ]) {
      const jpeg = await source
        .clone()
        .autoOrient()
        .resize({ width, height, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#09080d' })
        .toColourspace('srgb')
        .jpeg({ quality, mozjpeg: true })
        .timeout({ seconds: 5 })
        .toBuffer();
      if (jpeg.length <= target || (width === 560 && jpeg.length <= MAX_JPEG)) return jpeg;
    }
    throw invalid();
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw invalid();
  } finally {
    active--;
  }
}
