import nodemailer from 'nodemailer';
import { MAX_EPUB_BYTES, validateEpub } from '../../../../lib/kindle/epub.js';
import {
  checkCode, deliveryConfig, isAuthorized, readPost, rememberDevice, reply
} from '../../../../lib/kindle/delivery.js';

export const maxDuration = 60;

export async function POST(request) {
  const config = deliveryConfig();
  if (!config) return reply({ error: 'Email delivery hasn’t been set up yet.' }, 503);

  const form = await readPost(request, 'multipart/form-data', MAX_EPUB_BYTES + 32_768);
  if (form instanceof Response) return form;
  const known = isAuthorized(request, config);
  if (!known) {
    const failure = checkCode(config, form.get('code'));
    if (failure) return failure;
  }

  const file = form.get('file');
  if (!(file instanceof Blob)) return reply({ error: 'Choose an EPUB file first.' }, 400);
  if (file.size > MAX_EPUB_BYTES) return reply({ error: 'This site can send EPUBs up to 4 MB.' }, 413);
  const content = Buffer.from(await file.arrayBuffer());
  if (!await validateEpub(content)) {
    return reply({ error: 'Choose a complete, unprotected EPUB.' }, 422);
  }

  const title = String(form.get('title') ?? '').normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M} ,’'()-]/gu, '').slice(0, 100).trim() || 'Book';
  const { host, port, user, pass, from, to } = config;
  try {
    const transport = nodemailer.createTransport({
      host, port, secure: port === 465, requireTLS: true, auth: { user, pass },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
      disableFileAccess: true, disableUrlAccess: true
    });
    const result = await transport.sendMail({
      from, to, subject: 'Send to Kindle',
      attachments: [{ content, contentType: 'application/epub+zip', filename: title + '.epub' }]
    });
    if (!result.accepted.length) throw new Error('No accepted recipients');
  } catch {
    return reply({ error: 'Email delivery failed. Please try again later.' }, 502);
  }

  const response = reply({ sent: true });
  return known ? response : rememberDevice(request, response, config);
}
