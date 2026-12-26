import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import nodemailer from 'nodemailer';
import { GET as status, POST as pair } from '../src/app/api/kindle/setup/route.js';
import { POST as send } from '../src/app/api/kindle/send/route.js';
import { makeEpub } from './epub-fixture.js';

const url = 'https://example.org/api/kindle/';
const code = 'reader-pairing-test-2026';
const signup = (input = code, headers = {}) => pair(new NextRequest(url + 'setup', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ code: input })
}));
const current = cookie => status(new NextRequest(url + 'setup', { headers: { cookie } }));
function upload(bytes, { cookie = '', accessCode } = {}) {
  const body = new FormData();
  body.set('file', new Blob([bytes]), 'ignored.epub');
  body.set('to', 'attacker@example.org');
  body.set('title', 'A/B: An Example');
  if (accessCode) body.set('code', accessCode);
  return send(new NextRequest(url + 'send', { method: 'POST', body, headers: { cookie } }));
}

beforeEach(t => {
  Object.assign(process.env, {
    KINDLE_EMAIL: 'reader@kindle.com', KINDLE_ACCESS_CODE: code, SMTP_PORT: '587',
    SMTP_HOST: 'mail.invalid', SMTP_USER: 'sender@example.org', SMTP_PASS: 'test-only'
  });
  delete process.env.SMTP_FROM;
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async () => ({ accepted: ['reader@kindle.com'] })
  }));
});

test('missing server configuration and invalid recipient disable sending', async () => {
  process.env.KINDLE_EMAIL = 'reader@kindle.com,other@example.org';
  assert.equal((await signup()).status, 503);
  assert.equal((await upload('hello')).status, 503);
  process.env.KINDLE_EMAIL = 'reader@kindle.com';
  delete process.env.KINDLE_ACCESS_CODE;
  assert.deepEqual(await current('').json(), { configured: false, requiresCode: false });
  assert.equal(nodemailer.createTransport.mock.callCount(), 0);
});

test('pairing signs an expiring cookie without exposing addresses, code or credentials', async () => {
  assert.deepEqual(await current('').json(), { configured: true, requiresCode: true });
  assert.equal((await signup('wrong')).status, 401);
  assert.equal((await signup(code, { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await signup('x'.repeat(2000))).status, 413);
  const res = await signup();
  assert.equal(res.status, 200);
  const header = res.headers.get('set-cookie');
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  assert.match(header, /SameSite=strict/i);
  assert.ok(!header.includes(code));
  const cookie = header.split(';')[0];
  const paired = current(cookie);
  assert.match(paired.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await paired.json(), { configured: true, requiresCode: false });
  const altered = cookie.slice(0, -1) + (cookie.endsWith('a') ? 'b' : 'a');
  assert.equal((await current(altered).json()).requiresCode, true);
  process.env.KINDLE_ACCESS_CODE += '-rotated';
  assert.equal((await current(cookie).json()).requiresCode, true);
});

test('rejects unauthorized, invalid and oversized files before connecting to SMTP', async () => {
  assert.equal((await upload('book')).status, 401);
  assert.equal((await upload('invalid', { accessCode: code })).status, 422);
  assert.equal((await upload(Buffer.alloc(4_000_001), { accessCode: code })).status, 413);
  assert.equal(nodemailer.createTransport.mock.callCount(), 0);
});

test('sends a validated EPUB only to the configured Kindle with TLS and no disk access', async () => {
  const cookie = (await signup()).headers.get('set-cookie').split(';')[0];
  const bytes = makeEpub();
  let mail;
  nodemailer.createTransport.mock.mockImplementation(options => {
    assert.equal(options.requireTLS, true);
    assert.equal(options.disableFileAccess, true);
    assert.equal(options.disableUrlAccess, true);
    return { sendMail: async message => {
      mail = message;
      return { accepted: [mail.to] };
    } };
  });
  const response = await upload(bytes, { cookie });
  assert.deepEqual(await response.json(), { sent: true });
  assert.equal(mail.to, 'reader@kindle.com');
  assert.equal(mail.from, 'sender@example.org');
  assert.deepEqual(mail.attachments, [{
    content: bytes, contentType: 'application/epub+zip', filename: 'AB An Example.epub'
  }]);
});

test('an SMTP failure never claims success or exposes server details', async () => {
  nodemailer.createTransport.mock.mockImplementation(() => ({
    sendMail: async () => { throw new Error('secret SMTP detail'); }
  }));
  const response = await upload(makeEpub(), { accessCode: code });
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /secret/);
});
