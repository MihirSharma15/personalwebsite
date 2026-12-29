'use client';

import { useEffect, useRef, useState } from 'react';
import { countEntry } from '@/components/Visit';
import { aspect } from '@/lib/map/projection';
import { drawDots, inks } from './dots';
import { positions } from './positions';

function useVisits() {
  const [data, setData] = useState({ here: null, visits: [] });
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.visibilityState !== 'visible') return;
      await countEntry();
      try {
        const response = await fetch('/api/map', { signal: controller.signal, cache: 'no-store' });
        setData(await response.json());
      } catch {
        if (!controller.signal.aborted) setData(last => ({ ...last, visits: null }));
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return data;
}

export default function WorldMap() {
  const canvas = useRef(null);
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState(null);
  const [hovered, setHovered] = useState(null);
  const active = hovered ?? selected;
  const { here, visits } = useVisits();
  const height = width / aspect;
  const pins = positions(width, height, here);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(canvas.current.parentElement);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (width) drawDots(canvas.current, width, height, visits ?? []);
  }, [width, height, visits]);

  useEffect(() => {
    function clear(event) {
      if (event.type === 'keydown' ? event.key !== 'Escape' : event.target.closest('.map-home')) return;
      setSelected(null);
      setHovered(null);
    }
    document.addEventListener('keydown', clear);
    document.addEventListener('pointerdown', clear);
    return () => {
      document.removeEventListener('keydown', clear);
      document.removeEventListener('pointerdown', clear);
    };
  }, []);

  return (
    <main className="world-map" aria-label="Where I’ve lived and where people visit from">
      <figure>
        <div className="map-paper" style={{ aspectRatio: aspect }}>
          <canvas ref={canvas} role="img" aria-label="Dotted world map. Areas with more visits have darker dots." />
          {width > 0 && <>
            <svg className="map-lines" width={width} height={height} aria-hidden="true">
              {pins.map(pin => (
                <line key={pin.name} x1={pin.x} y1={pin.y} x2={pin.tx} y2={pin.ty}
                  className={pin.viewer ? 'map-viewer' : undefined} />
              ))}
            </svg>
            {pins.map(pin => {
              const open = active === pin.name;
              const Wrap = pin.viewer ? 'div' : 'button';
              const controls = pin.viewer ? {} : {
                type: 'button',
                'aria-label': pin.name + ', ' + pin.region + '. ' + pin.story,
                'aria-expanded': open,
                onPointerEnter: e => { if (e.pointerType === 'mouse') setHovered(pin.name); },
                onPointerLeave: () => setHovered(null),
                onFocus: e => { if (e.target.matches(':focus-visible')) setSelected(pin.name); },
                onBlur: () => setSelected(null),
                onClick: () => setSelected(last => last === pin.name ? null : pin.name)
              };
              return (
                <Wrap key={pin.name} className={pin.viewer ? 'map-reader map-viewer' : 'map-home'}
                  style={{ left: pin.tx, top: pin.ty, '--dx': (pin.x - pin.tx) + 'px', '--dy': (pin.y - pin.ty) + 'px' }}
                  {...controls}>
                  <span className={'map-point' + (pin.shared ? ' map-shared' : '')} />
                  <span className="map-name">{pin.name}{open && ', ' + pin.region}</span>
                  {open && <span className="map-story">{pin.story}</span>}
                </Wrap>
              );
            })}
          </>}
        </div>
        <figcaption>
          <span className="map-homes-key">Where I’ve lived</span>
          {visits ? <span className="map-scale">
            Fewer visits
            <span aria-hidden="true">{inks.map(ink => <i key={ink} style={{ background: ink }} />)}</span>
            More visits
          </span> : <span>Visits temporarily unavailable</span>}
        </figcaption>
      </figure>
    </main>
  );
}
