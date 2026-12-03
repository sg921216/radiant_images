import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import type { V1Bootstrap } from '@radiant/shared';
import { PublishedSnapshot } from './app/lib/publicContent';
import { PublicBody } from './app/components/PublicBody';
import { ServicePage } from './app/components/ServicePage';
import Home from './app/routes/public/home';
import About from './app/routes/public/about';
import Portfolio from './app/routes/public/portfolio';
import Contact from './app/routes/public/contact';
import Faq from './app/routes/public/faq';

function route(path: string) {
  switch (path) {
    case '/':
      return <Home />;
    case '/portfolio':
      return <Portfolio />;
    case '/about':
      return <About />;
    case '/faq':
      return <Faq />;
    case '/contact':
      return <Contact />;
    case '/maternity':
    case '/newborn':
    case '/family':
      return <ServicePage type={path.slice(1) as 'maternity' | 'newborn' | 'family'} />;
    default:
      throw new Error('Unknown marketing route');
  }
}

export function renderReactBody(url: URL, data: V1Bootstrap) {
  return renderToString(
    <StaticRouter location={url.pathname + url.search}>
      <PublishedSnapshot data={data}>
        <PublicBody>{route(url.pathname)}</PublicBody>
      </PublishedSnapshot>
    </StaticRouter>,
  );
}
