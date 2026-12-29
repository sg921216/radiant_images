import { isDeepStrictEqual } from 'node:util';

type Interval = {
  from: string;
  until: string;
  builds: string[];
  source: string;
  noPublicTraffic?: boolean;
};
type History = {
  target: string;
  source: string;
  start: string;
  through: string;
  feedSeparatedAt: string;
  cacheClearedAt: string;
  feedLastReturnedPortraitAt: string | null;
  intervals: Interval[];
  gaps?: unknown[];
};
type Closure = {
  affectedBuild: string;
  from: string;
  until: string;
  successor: string;
  soleFrom: string;
  soakEnd: string;
  reviewedAt: string;
  reviewThrough: string;
  lastPossiblePortraitResponseAt?: string;
  lastResponseEvidence?: string;
  reviewed: number;
  withdrawn: number;
  verifiedAbsent: number;
  guardianPermissionsReviewed: boolean;
  permissionEvidence: string;
  risk: string;
  rationale: string;
  approvedBy: string;
  approvedAt: string;
  expiresOnRenewedService: boolean;
  expiresOnPortraitFeed: boolean;
};

function requireEvidence(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error('Build exposure inventory: ' + message);
}
function utc(value: string) {
  const instant = Date.parse(value);
  requireEvidence(
    typeof value === 'string' &&
      Number.isFinite(instant) &&
      new Date(instant).toISOString() === value.replace(/(?<=\d{2}:\d{2}:\d{2})Z$/, '.000Z'),
    'expected a UTC timestamp',
  );
  return instant;
}
const documented = (value: unknown) => typeof value === 'string' && Boolean(value.trim());
const classes = ['no_public_portraits', 'verified_deadline', 'exposed_without_deadline', 'unknown'];

function validateClosure(c: Closure, history: History, rows: Map<string, string>) {
  const exposed = rows.get(c.affectedBuild) === 'exposed_without_deadline';
  const serving = history.intervals.filter((interval) => interval.builds.includes(c.affectedBuild));
  requireEvidence(
    serving.length && c.from === serving[0]!.from && c.until === serving.at(-1)!.until,
    'closure does not cover the identified build and dates',
  );
  requireEvidence(rows.get(c.successor) === 'verified_deadline', 'missing bounded successor');
  const sole = utc(c.soleFrom),
    end = utc(c.soakEnd),
    approved = utc(c.approvedAt);
  requireEvidence(
    utc(c.until) <= sole &&
      utc(history.cacheClearedAt) <= sole &&
      end - sole >= 7 * 86400000 &&
      end <= approved &&
      approved <= utc(history.through),
    'missing seven-day soak or dated approval',
  );
  const soak = history.intervals.filter((i) => utc(i.until) > sole && utc(i.from) < end);
  requireEvidence(
    soak.length && soak.every((i) => i.builds.length === 1 && i.builds[0] === c.successor),
    'successor was not the sole serving build throughout the soak',
  );
  const reviewed = utc(c.reviewedAt);
  let reviewBoundary = utc(history.cacheClearedAt);
  if (exposed && c.lastPossiblePortraitResponseAt) {
    const last = utc(c.lastPossiblePortraitResponseAt);
    requireEvidence(
      documented(c.lastResponseEvidence) &&
        last <= reviewBoundary &&
        (history.feedLastReturnedPortraitAt === null ||
          utc(history.feedLastReturnedPortraitAt) <= last),
      'unverified last portrait response',
    );
    reviewBoundary = last;
  }
  requireEvidence(
    utc(c.reviewThrough) >= reviewBoundary &&
      utc(c.reviewThrough) >= utc(c.until) &&
      utc(c.reviewThrough) <= reviewed &&
      reviewed <= approved,
    'incomplete portrait review period',
  );
  requireEvidence(
    [c.reviewed, c.withdrawn, c.verifiedAbsent].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      (!exposed || c.reviewed > 0) &&
      c.reviewed >= c.withdrawn &&
      c.withdrawn === c.verifiedAbsent &&
      c.guardianPermissionsReviewed === true &&
      documented(c.permissionEvidence),
    'incomplete permission or withdrawal review',
  );
  requireEvidence(
    c.approvedBy === 'Rebekah' &&
      documented(c.rationale) &&
      documented(c.risk) &&
      c.expiresOnRenewedService === true &&
      c.expiresOnPortraitFeed === true,
    'incomplete owner exception',
  );
}

export function checkedExposure(acceptance: string, target: string, observed?: unknown): string[] {
  const sections = acceptance.split(/^### Build exposure inventory\s*$/m);
  requireEvidence(sections.length === 2, 'missing or duplicate inventory');
  const section = sections[1]!.split(/^#{1,3} /m)[0]!;
  const rows = new Map<string, string>();
  const table = section.split(/\r?\n/).filter((line) => line.startsWith('|'));
  requireEvidence(
    table[0]?.startsWith('| Build ID |') && table[1]?.startsWith('| ---'),
    'missing build table',
  );
  for (const line of table.slice(2)) {
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim().replace(/^`|`$/g, ''));
    const id = cells[0]!,
      kind = cells[5]!;
    requireEvidence(
      cells.length === 6 &&
        cells.every(documented) &&
        /^[a-f0-9]{64}$/.test(id) &&
        classes.includes(kind) &&
        !rows.has(id),
      'invalid or duplicate build row',
    );
    rows.set(id, kind);
  }
  const blocks = [...section.matchAll(/^```json\s*$([\s\S]*?)^```\s*$/gm)];
  requireEvidence(rows.size && blocks.length === 1, 'missing reviewed serving history');
  const { history, closures } = JSON.parse(blocks[0]![1]!) as {
    history: History;
    closures: Closure[];
  };
  requireEvidence(
    history?.target === target &&
      documented(history.source) &&
      Array.isArray(history.intervals) &&
      history.intervals.length &&
      Array.isArray(closures),
    'incomplete target history',
  );
  requireEvidence(
    observed === undefined || isDeepStrictEqual(history, observed),
    'reviewed history differs from the observed target',
  );
  requireEvidence(
    history.gaps === undefined || (Array.isArray(history.gaps) && history.gaps.length === 0),
    'unresolved serving history',
  );
  const through = utc(history.through);
  let from = utc(history.start);
  requireEvidence(
    utc(history.feedSeparatedAt) <= utc(history.cacheClearedAt) &&
      utc(history.cacheClearedAt) <= through &&
      through <= Date.now(),
    'unverified legacy feed clearance',
  );
  const lastPortrait =
    history.feedLastReturnedPortraitAt === null ? null : utc(history.feedLastReturnedPortraitAt);
  requireEvidence(
    lastPortrait === null || lastPortrait <= utc(history.cacheClearedAt),
    'legacy feed resumed returning portraits',
  );
  const possibleExposure = new Set<string>();
  for (const interval of history.intervals) {
    requireEvidence(
      utc(interval.from) === from &&
        utc(interval.until) > from &&
        documented(interval.source) &&
        Array.isArray(interval.builds) &&
        (interval.builds.length
          ? interval.noPublicTraffic === undefined || interval.noPublicTraffic === false
          : interval.noPublicTraffic === true) &&
        interval.builds.every((id) => rows.has(id)) &&
        new Set(interval.builds).size === interval.builds.length,
      'unidentified interval, gap or missing build row',
    );
    // A tab can keep reading the old feed after its build stops serving new visitors.
    if (lastPortrait !== null && from <= lastPortrait)
      for (const id of interval.builds) possibleExposure.add(id);
    from = utc(interval.until);
  }
  requireEvidence(from === through, 'incomplete serving interval');
  const exceptions = new Map(closures.map((c) => [c.affectedBuild, c]));
  requireEvidence(exceptions.size === closures.length, 'duplicate closure');
  const results: string[] = [];
  for (const [id, kind] of rows) {
    if (possibleExposure.has(id))
      requireEvidence(
        kind !== 'no_public_portraits' && (kind !== 'unknown' || !!exceptions.get(id)?.reviewed),
        'legacy portrait response requires a documented review for ' + id,
      );
    if (kind === 'unknown' || kind === 'exposed_without_deadline') {
      const closure = exceptions.get(id);
      requireEvidence(closure, 'missing closure for ' + id);
      validateClosure(closure, history, rows);
      exceptions.delete(id);
      results.push(id + ' approved exposure exception');
    } else {
      results.push(id + ' ' + kind);
    }
  }
  requireEvidence(!exceptions.size, 'closure names the wrong build');
  return results;
}
