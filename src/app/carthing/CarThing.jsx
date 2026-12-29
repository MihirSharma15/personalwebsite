import { useEffect, useRef } from 'react';
import { Plus } from 'lucide-react';
import { normalize } from '@/lib/carthing/schema';
import { mountDevice } from './renderDevice';

// Geometry is in the faceplate's 700 × 374 coordinate system. The actual
// display is a separate 5:3 surface so it can show the real upload and note.
export default function CarThing({ photo, name, message, received, busy, choose, picker, error }) {
  const canvas = useRef(null);
  const plane = useRef(null);
  useEffect(() => mountDevice(canvas.current, plane.current), []);
  return (
    <>
      <canvas ref={canvas} className="drop-model" width="1540" height="888" aria-hidden="true" />
      <div ref={plane} className="drop-plane">
        <div className="drop-shell" aria-hidden="true">
          <i className="drop-tag">
            <span>
              <svg viewBox="0 0 20 20" fill="currentColor">
                <circle cx="10" cy="10" r="10" />
                <path
                  d="M3 7Q10 4 17 8M4 10Q10 7.5 16 11M5 13Q10 11 15 14"
                  fill="none"
                  stroke="#38373a"
                  strokeLinecap="round"
                  strokeWidth="1.6"
                />
              </svg>
              Spotify
            </span>
          </i>
          <div className="drop-presets">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="drop-body">
            <div className="drop-face" />
          </div>
          <div className="drop-back-key" />
        </div>
        <div className="drop-glass">
          <button
            id="drop-photo"
            ref={picker}
            type="button"
            disabled={!!busy || received}
            onClick={choose}
            aria-label={received ? 'Photo received' : photo ? 'Replace photo' : 'Choose a photo'}
            aria-describedby={error ? 'photo-error' : undefined}
          >
            {received ? (
              <svg className="drop-tick" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                <path
                  d="M7 25L19 36L41 12"
                  pathLength="1"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : photo ? (
              <img src={photo.src} data-wide={photo.wide} alt="Your photo as it will fit on the frame" />
            ) : (
              <span className="drop-pick">
                <Plus aria-hidden="true" strokeWidth={1.45} />
                {busy || 'Choose a photo'}
              </span>
            )}
          </button>
          {photo && (normalize(name) || normalize(message)) && (
            <div className="drop-caption" aria-hidden="true">
              <b>From {normalize(name) || 'you'}</b>
              {normalize(message) && <span>{normalize(message)}</span>}
            </div>
          )}
        </div>
        <div className="drop-dial" aria-hidden="true" />
      </div>
    </>
  );
}
