import type { V1Bootstrap } from '@radiant/shared';
import { businessDetails, serialized } from '../lib/metadata';
export function StructuredData({
  path,
  data,
  origin,
}: {
  path: string;
  data: V1Bootstrap | null;
  origin: string;
}) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serialized(businessDetails(path, data, origin)) }}
    />
  );
}
