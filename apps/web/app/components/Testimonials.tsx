import type { V1Bootstrap } from '@radiant/shared';

export function Testimonials({ entries }: { entries: V1Bootstrap['testimonials'] }) {
  if (!entries.length) return null;
  return (
    <section aria-labelledby="testimonial-title">
      <h2 id="testimonial-title">Kind words</h2>
      {entries.map((entry) => (
        <figure key={entry.id}>
          <blockquote>{entry.quote}</blockquote>
          <figcaption>{entry.attribution}</figcaption>
        </figure>
      ))}
    </section>
  );
}
