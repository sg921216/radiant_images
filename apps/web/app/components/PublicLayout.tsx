import type { ReactNode } from 'react';
import { Header } from './Header';
import { PublicBody } from './PublicBody';
export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a className="skip-link" href="#main" tabIndex={0}>
        Skip to content
      </a>
      <Header />
      <PublicBody>{children}</PublicBody>
    </>
  );
}
