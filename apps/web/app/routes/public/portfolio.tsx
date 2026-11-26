import { Gallery } from '../../components/Gallery';
import { usePublicContent } from '../../lib/publicContent';

export default function Portfolio() {
  const { data } = usePublicContent();
  return (
    <section aria-labelledby="portfolio-title">
      <h1 id="portfolio-title">Portfolio</h1>
      <Gallery images={data?.gallery ?? []} loading={!data} />
    </section>
  );
}
