# 38-photo performance benchmark

The studio benchmark uses the original 38 T050 photographs in display order. The gallery
has 18 Family, 11 Maternity and 9 Newborn photos. Release tests seed 200 synthetic clients.
The publishing limit stays at 60 photos.

## Private local run

Use the existing T050 export under the ignored `.wrangler/t050-measure/` directory. It
contains `fixture.json` and `webp/<id>/{full,card,thumb}.webp` for each photograph.
In PowerShell, run the following from the repository root.

```powershell
$env:RI_STUDIO_BENCHMARK = '1'
try {
  pnpm exec playwright test e2e/performance.spec.ts --project=chromium-desktop --workers=1 --retries=0
} finally {
  Remove-Item Env:RI_STUDIO_BENCHMARK
  pnpm security:artifacts
}
```

[The loader](../../performance-gallery.ts) checks the exact ordered metadata and the
[original T050 storage digest](../../../specs/002-radiant-images-v1-intent/evidence/t050-portfolio-cpu-20261203.json).
Missing or changed files fail the run. The tests use loopback storage and suppress failure
screenshots in this mode. Keep the photos and private inventory out of Git and CI.
Benchmark use does not establish permission to publish or approve final alt text.

## Synthetic CI run

Without the flag, the suite takes the first 18 Family, 11 Maternity and 9 Newborn entries
from the synthetic manifest, preserving order within each group. Each report identifies
its fixture. The library retains all 60 textures used in earlier runs. Regenerate it with
`pnpm exec tsx scripts/generate-performance-fixtures.ts`. The manifest records dimensions,
byte sizes and SHA-256 hashes. Its `approvedPhotos: false` refers to the synthetic textures.
