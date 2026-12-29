import test from 'node:test';
import assert from 'node:assert/strict';
import { BlobPreconditionFailedError } from '@vercel/blob';
import { isVisit, visitorLocation, recordVisit } from '../src/lib/map/visits.js';
import { project } from '../src/lib/map/projection.js';
import grids from '../src/data/world-dots.json' with { type: 'json' };

test('the private marker comes only from geographic headers and preserves zero', () => {
  const locate = (latitude, longitude) => visitorLocation(new Headers({
    'x-vercel-ip-latitude': latitude, 'x-vercel-ip-longitude': longitude
  }));
  assert.deepEqual(locate('47.6101', '-122.2015'), [47.6, -122.2]);
  assert.deepEqual(locate('0', '0'), [0, 0]);
  assert.equal(visitorLocation(new Headers()), null);
  for (const bad of [['', '0'], ['-91', '16'], ['34', '181'], ['NaN', '0'], ['23', ' ']]) {
    assert.equal(locate(...bad), null);
  }
});

test('count same-origin browser entries and ignore cross-site submissions and crawlers', () => {
  const allowed = (origin, agent, site = 'same-origin') => isVisit(new Request('https://mihirsharma.dev/api/map', {
    method: 'POST', headers: { origin, 'user-agent': agent, 'sec-fetch-site': site }
  }));
  assert(allowed('https://mihirsharma.dev', 'Mozilla/5.0'));
  assert(!allowed('https://other.example', 'Mozilla/5.0'));
  assert(!allowed('https://mihirsharma.dev', 'Mozilla/5.0', 'cross-site'));
  assert(!allowed('https://mihirsharma.dev', 'Googlebot/2.1'));
  assert(isVisit(new Request('http://localhost:3487/api/map', {
    method: 'POST', headers: { origin: 'http://127.0.0.1:3487', host: '127.0.0.1:3487' }
  })));
});

test('simultaneous visits to one area increment one counter without losing a write', async () => {
  let counts = {}, etag;
  const db = {
    read: async () => ({ counts: { ...counts }, etag }),
    tag: async () => etag,
    async write(next, expected) {
      if (expected !== etag) throw new BlobPreconditionFailedError();
      counts = next;
      etag = 'v' + (Number(etag?.slice(1) || 0) + 1);
    }
  };
  await Promise.all([recordVisit([47.6, -122.2], db), recordVisit([47.7, -122.3], db)]);
  await recordVisit([12.9, 77.6], db);
  assert.deepEqual(counts, { '48,-122': 2, '13,78': 1 });
});

test('both grid resolutions cover all continents and leave ocean gaps', () => {
  for (const { columns, rows } of grids) {
    function onLand(lat, lon) {
      const { x, y } = project(lat, lon);
      const row = rows[Math.floor(y * rows.length)];
      return row.filter(n => n <= x * columns).length % 2 === 1;
    }
    for (const [lat, lon] of [[39, -99], [-10, -57], [51, 13], [25, 78], [9, 20], [-24, 134], [-81, 90]]) {
      assert(onLand(lat, lon), [lat, lon].join(','));
    }
    assert(!onLand(0, -150));
    assert(!onLand(-30, 70));
  }
});
