import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server.js';

const COOKIE = 'kindle_device';
const LIFETIME = 180 * 24 * 60 * 60;

export function deliveryConfig() {
  const {
    KINDLE_EMAIL: to, KINDLE_ACCESS_CODE: code, SMTP_HOST: host,
    SMTP_USER: user, SMTP_PASS: pass, SMTP_FROM: from = user, SMTP_PORT = '587'
  } = process.env;
  const port = Number(SMTP_PORT);
  if (!host || !user || !pass || !Number.isInteger(port) || port < 1 || port > 65535 ||
      !code || code.trim().length < 12 || code.length > 128 ||
      !/^[a-z0-9._+-]+@kindle\.com$/i.test(to ?? '') ||
      !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]+$/i.test(from ?? '')) return null;
  return { to, code, from, host, port, user, pass };
}

export function reply(data, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

// Bound streamed requests too, including when no Content-Length is provided.
export async function readPost(request, type, limit) {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const host = request.headers.get('host') || request.nextUrl.host;
  if ((site && site !== 'same-origin') ||
      (!site && origin && origin !== 'https://' + host && origin !== 'http://' + host)) {
    return reply({ error: 'Please try again from the Kindle page.' }, 403);
  }
  if (request.headers.get('content-type')?.split(';')[0].toLowerCase() !== type) {
    return reply({ error: 'Unsupported request format.' }, 415);
  }
  const tooLarge = () => reply({
    error: type === 'multipart/form-data' ? 'That file is too large to send.' : 'Please use a shorter value.'
  }, 413);
  if (Number(request.headers.get('content-length')) > limit) return tooLarge();
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of request.body) {
      size += chunk.length;
      if (size > limit) return tooLarge();
      chunks.push(chunk);
    }
    const body = new Response(Buffer.concat(chunks), { headers: request.headers });
    return type === 'multipart/form-data' ? await body.formData() : await body.json();
  } catch {
    return reply({ error: 'Please try again.' }, 400);
  }
}

function signature(config, expires, code = config.code) {
  return createHmac('sha256', config.pass)
    .update(JSON.stringify([config.to, expires, code]))
    .digest('hex');
}

export function isAuthorized(request, config = deliveryConfig()) {
  if (!config) return false;
  const value = request.cookies.get(COOKIE)?.value || '';
  const parts = /^(\d{10})\.([a-f0-9]{64})$/.exec(value);
  return !!parts && Number(parts[1]) * 1000 > Date.now() &&
    timingSafeEqual(Buffer.from(parts[2]), Buffer.from(signature(config, parts[1])));
}

export function rememberDevice(request, response, config) {
  const expires = String(Math.floor(Date.now() / 1000) + LIFETIME);
  response.cookies.set(COOKIE, expires + '.' + signature(config, expires), {
    httpOnly: true, sameSite: 'strict', path: '/api/kindle', maxAge: LIFETIME,
    secure: process.env.NODE_ENV === 'production' || request.nextUrl.protocol === 'https:'
  });
  return response;
}

// A per-process backstop. Already paired readers never need to submit another code.
let failures = [];
export function checkCode(config, code) {
  if (!code || typeof code !== 'string') return reply({ error: 'Enter your Kindle code.' }, 401);
  const now = Date.now();
  failures = failures.filter(time => time > now - 5 * 60 * 1000);
  if (failures.length >= 10) return reply({ error: 'Please wait five minutes and try again.' }, 429);
  if (code.length > 128 ||
      !timingSafeEqual(Buffer.from(signature(config, 'pair', code)), Buffer.from(signature(config, 'pair')))) {
    failures.push(now);
    return reply({ error: 'That code didn’t match. Please try again.' }, 401);
  }
  return null;
}
