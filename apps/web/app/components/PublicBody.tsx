import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { usePublicContent } from '../lib/publicContent';
import { studioEmail, studioName } from '../lib/metadata';
import { SocialLinks } from './SocialLinks';
import { Banner } from './Banner';

export function PublicBody({ children }: { children: ReactNode }) {
  const { data, error, lastEmail, refresh } = usePublicContent();
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    main.current?.focus({ preventScroll: true });
  }, [pathname]);
  const email = lastEmail || studioEmail;
  return (
    <>
      <Banner banner={data?.banner ?? null} />
      <main ref={main} id="main" tabIndex={-1}>
        {error && !data && pathname !== '/contact' ? (
          <section className="status-panel">
            <h1>Studio content is temporarily unavailable</h1>
            <p role="status">{error}</p>
            <button onClick={() => void refresh()}>Try again</button>
            <p>
              <a href={'mailto:' + email}>{email}</a>
            </p>
          </section>
        ) : (
          children
        )}
      </main>
      <footer className="site-footer">
        <Link to="/">{studioName}</Link>
        <p>Maternity · Newborn · Family</p>
        <Link to="/contact">Let’s plan your session</Link>
        <SocialLinks links={data?.socialLinks ?? []} />
      </footer>
    </>
  );
}
