import {
  checkCode, isAuthorized, readPost, rememberDevice, reply
} from '../../../../lib/kindle/delivery.js';
import { readerConfig } from '../../../../lib/kindle/personal.js';

function status(config, requiresCode) {
  const info = { configured: Boolean(config), requiresCode };
  if (config?.shareOnly) info.shareOnly = true;
  return reply(info);
}

export function GET(request) {
  const config = readerConfig();
  return status(config, !!config && !isAuthorized(request, config));
}

export async function POST(request) {
  const config = readerConfig();
  if (!config) return reply({ error: 'Kindle setup isn’t available yet.' }, 503);
  const body = await readPost(request, 'application/json', 1024);
  if (body instanceof Response) return body;
  const failure = checkCode(config, body?.code);
  if (failure) return failure;
  return rememberDevice(request, status(config, false), config);
}
