# Picture Frame

The form lives at [/carthing](https://mihirsharma.dev/carthing) and keeps the site's navigation.

- **Photo** opens the file picker from the Car Thing screen. Choosing a photo advances to the message. The draft stays in the browser until the sender presses **Send photo**.
- **Message** shows a smaller live preview with the name and optional note. **Before you send** opens an optional explanation of permission and visibility. Pressing **Send photo** confirms permission for the current photo. **Try again** retries the same submission.
- **Status** shows a receipt and removal link after acceptance, or a retry and an option to edit after a failure. Acceptance doesn't guarantee that the frame displayed the photo.

The preview uses the same locally served Satoshi webfont from Fontshare and grain artwork as the frame. Motion respects the browser's reduced motion preference. Edit `Story` in `src/app/carthing/page.jsx` for the **What is this?** dropdown on the Photo step. **How it works** keeps visibility, storage and removal details available on every step.

## Run and verify

Use a current Node 22 or 24 release. Run `npm ci`, `node --test tests/carthing.test.mjs`, `npm run build`, then `npm start`. Without private configuration the page renders and the API returns 503. Tests use synthetic images and an in-memory store.

## Production configuration

Connect a **private** Vercel Blob store to the personalwebsite project. Provide BLOB_READ_WRITE_TOKEN on the server only. Generate two independent random 32-byte tokens as lowercase hex. Store the SHA-256 of each 64-character token string, without a trailing newline, as the production sensitive variables CARTHING_DEVICE_SHA256 and CARTHING_OWNER_SHA256. Give only the read token to the Pi. Keep the owner token off the Pi and out of Git. Redeploy after rotation. Never use a NEXT_PUBLIC variable. Use separate credentials and storage for preview tests.

## Version 1

- Anonymous multipart POST /api/carthing/v1/submissions accepts one photo, name, optional message, permission=true and a random UUID v4 Idempotency-Key header. The current form sends `X-Frame-Playback: 24h` for every photo, including those with an empty note. Older tabs without this header keep their single-use terms. Identical retries return the same receipt. The receipt is a reference for removal, never a read credential.
- GET /api/carthing/v1/device requires the device bearer token. The Pi requests `?queue=1` for the ordered receipt list and revision, then `?seq=N` for each missing display copy. Each media response carries one base64 JPEG in latestDrop. The list also carries the legacy single-use latestDrop or null. If-None-Match accepts a quoted revision. A runtime-cache hint speeds up checks without carrying media or contributor data. Force a full read after reconnect and every ten minutes. An expired or disabled device cannot read new content.
- POST /api/carthing/v1/owner takes the owner bearer and JSON with action status, pause, resume, revoke, enable or withdraw. For withdraw include the receipt id. Revocation applies to subsequent reads. Rotate a lost device token before re-enabling it. Restore this page independently by reverting the feature commit after pausing intake.

No SQL service is needed. The first accepted reservation creates private carthing/v1/state.json with schema 1. ETag preconditions serialize updates. Never reset revision or reuse the namespace across devices. A receipt, fingerprint and pseudonymous rate counters are pruned after 24 hours on subsequent changes. Temporary guest files under carthing/v1/guest carry a one-day Blob TTL as a backstop. Media is available for delivery for 24 hours. The Pi starts a separate 24-hour timer on delivery. Only receipt references remain eligible for withdrawal for an extra day so a late delivery can still be removed. Use the queue field in owner status to find these IDs. Withdrawal removes just the requested entry. The API refuses expired data immediately. Provider TTL cleanup is asynchronous and the application keeps no backups. The website never holds the owner album.

The form retries a temporary service failure or missing response once with the same key and fields. It respects short Retry-After delays and leaves paused uploads, rate limits and validation errors for the user. One identical retry from the same source within 90 seconds shares the original rate slot. After acceptance, the receipt takes precedence over rate limits. If a server failure persists, use the displayed eight-character reference to locate the failed step in the function logs. Keep the photo and contributor details out of diagnostic logs.

Admission is open. Start at five attempts per source per ten minutes and 100 overall per rolling day. Monitor the project's shared Hobby quotas, especially invocations and Blob operations. The device checks about every five seconds while online. If the API is unavailable, the cached owner album continues. A production smoke test should check anonymous denial on the read and owner endpoints, send a synthetic image, confirm a receipt, verify interruption on the frame and withdraw that receipt. Avoid logging bodies and tokens.
