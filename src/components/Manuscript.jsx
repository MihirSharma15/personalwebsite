'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSelectedLayoutSegment } from 'next/navigation';
import LoadingState from './LoadingState';

const routes = [
  ['/', 'home', 'Home'],
  ['/travel', 'travel', 'Travel'],
  ['/whats-next', 'whats-next', "What's Next"],
  ['/blog', 'blog', 'Blog']
];

const quirks = [
  ['/map', 'Map'],
  ['/carthing', 'Car Thing']
];

export default function Manuscript({ children }) {
  const pathname = usePathname();
  const isTravel = pathname === '/travel';
  const isKindle = useSelectedLayoutSegment() === 'kindle';
  // Unknown paths have their own scene and must never wait for manuscript-ready.
  const usesManuscript = !isTravel && (pathname === '/quote' || routes.some(([href]) => href === pathname));
  const [isReady, setIsReady] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [quirksOpen, setQuirksOpen] = useState(false);
  const navToggle = useRef(null);
  const quirksRef = useRef(null);
  const quirksButton = useRef(null);
  const rendererRef = useRef(null);

  function closeNav() {
    setQuirksOpen(false);
    setNavOpen(false);
  }

  useEffect(() => {
    document.body.classList.toggle('non-home', pathname !== '/');
    document.body.classList.toggle('travel-page', isTravel);
    closeNav();
  }, [pathname, isTravel]);

  useEffect(() => {
    if (!navOpen && !quirksOpen) return;
    const mobile = window.matchMedia('(max-width: 600px), (max-height: 480px) and (pointer: coarse)');
    function onKey(event) {
      if (event.key !== 'Escape') return;
      if (quirksOpen) {
        setQuirksOpen(false);
        quirksButton.current?.focus();
      } else {
        setNavOpen(false);
        navToggle.current?.focus({ preventScroll: true });
      }
    }
    function onOutside(event) {
      if (!quirksRef.current?.contains(event.target)) setQuirksOpen(false);
    }
    mobile.addEventListener('change', closeNav);
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('focusin', onOutside);
    return () => {
      mobile.removeEventListener('change', closeNav);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('focusin', onOutside);
    };
  }, [navOpen, quirksOpen]);

  useEffect(() => {
    if (!usesManuscript) {
      rendererRef.current?.setRendererActive(false);
      return;
    }
    let cancelled = false;
    const onReady = () => {
      setIsReady(true);
    };

    window.addEventListener('manuscript-ready', onReady, { once: true });
    // Routes that draw their own scene leave this renderer asleep.
    import('@/lib/renderer.js').then(renderer => {
      rendererRef.current = renderer;
      renderer.setRendererActive(!cancelled);
    });

    return () => {
      cancelled = true;
      rendererRef.current?.setRendererActive(false);
      window.removeEventListener('manuscript-ready', onReady);
    };
  }, [usesManuscript]);

  if (isKindle) return children;

  return (
    <>
      <div className="page-content" inert={navOpen}>{children}</div>
      <div className={`loading-overlay${isReady || !usesManuscript ? ' loading-overlay--complete' : ''}`} aria-hidden={isReady || !usesManuscript}>
        {!isReady && usesManuscript && <LoadingState />}
      </div>
      <canvas id="manuscript" hidden={!usesManuscript} />
      <button
        ref={navToggle}
        type="button"
        className="nav-toggle"
        aria-label={navOpen ? 'Close menu' : 'Open menu'}
        aria-expanded={navOpen}
        aria-controls="section-nav"
        onClick={() => navOpen ? closeNav() : setNavOpen(true)}
      >
        <span /><span /><span />
      </button>
      <nav className="section-nav" id="section-nav" aria-label="Main"><div className="nav-links">
        {routes.map(([href, id, label]) => <Link href={href} data-route={id} aria-current={pathname === href ? 'page' : undefined} onClick={closeNav} key={id}>{label}</Link>)}
        <div className="quirks" ref={quirksRef}>
          <button
            ref={quirksButton}
            type="button"
            aria-expanded={quirksOpen}
            aria-controls="quirks-links"
            onClick={() => setQuirksOpen(open => !open)}
          >
            Quirks
          </button>
          <div id="quirks-links" hidden={!quirksOpen}>
            {quirks.map(([href, label]) => (
              <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined} onClick={closeNav}>
                {label}
              </Link>
            ))}
          </div>
        </div>
      </div></nav>
      <nav className="links" inert={navOpen}>
        <a href="mailto:mihirxsharma15@gmail.com">mihirxsharma15 [at] gmail [dot] com</a>
        <a href="https://www.linkedin.com/in/MihirSharma15" target="_blank" rel="noopener">LinkedIn</a>
        <a href="https://x.com/mihirsharma2005" target="_blank" rel="noopener">X</a>
      </nav>
      <div className="scroll-spacer" aria-hidden="true" hidden={!usesManuscript} />
    </>
  );
}
