import { Links, Meta, Outlet, Scripts, ScrollRestoration, useLocation } from 'react-router';
import { routeMetadata, serialized } from './lib/metadata';
import { PublicContentProvider, usePublicContent } from './lib/publicContent';
import { PublicLayout } from './components/PublicLayout';
import { StructuredData } from './components/StructuredData';
import './styles/theme.css';
import './styles/print.css';
function Document() {
  const { pathname } = useLocation();
  const { data } = usePublicContent();
  const metadata = routeMetadata(pathname, data);
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{metadata.title}</title>
        <meta name="robots" content={metadata.robots} />
        <meta name="referrer" content="no-referrer" />
        {metadata.canonical && (
          <>
            <meta name="description" content={metadata.description} />
            <link rel="canonical" href={metadata.canonical} />
            <StructuredData path={pathname} data={data} origin={metadata.canonical} />
            <script
              id="studio-publication"
              type="application/json"
              dangerouslySetInnerHTML={{ __html: serialized(data) }}
            />
          </>
        )}
        <Meta />
        <Links />
      </head>
      <body>
        {metadata.canonical ? (
          <PublicLayout>
            <Outlet />
          </PublicLayout>
        ) : (
          <Outlet />
        )}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
export default function Root() {
  const { pathname } = useLocation();
  return routeMetadata(pathname).canonical ? (
    <PublicContentProvider>
      <Document />
    </PublicContentProvider>
  ) : (
    <Document />
  );
}
