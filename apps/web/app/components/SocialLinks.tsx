import type { V1Bootstrap } from '@radiant/shared';

export function SocialLinks({ links }: { links: V1Bootstrap['socialLinks'] }) {
  if (!links.length) return null;
  return (
    <nav aria-label="Studio social profiles" className="social-links">
      {links.map((link) => (
        <a key={link.id} href={link.url} rel="noreferrer">
          {link.label}
        </a>
      ))}
    </nav>
  );
}
