import { DurableObject } from 'cloudflare:workers';
import {
  admit,
  expiresAt,
  expected,
  quota,
  repository,
  resultKey,
  scheduledAt,
  verifyPopulation,
  verifyRun,
} from './permit.mjs';

const marker = 'Updated only after the capacity envelope was captured.';
const client = "printf('62%024d',1)";
const codes = new Set([
  'github_run_not_authorized',
  'copy_mismatch',
  'meter_unavailable',
  'outside_restore_window',
  'daily_quota',
  'fixture_changed',
  'control_changed',
  'day28_not_refused',
  'failed_restore_reopened',
  'import_unverified',
  'reopen_unverified',
  'storage_inventory',
  'interrupted_after_claim',
]);

async function measure(env) {
  const midnight = new Date().toISOString().slice(0, 10) + 'T00:00:00Z';
  return quota(
    await env.ANALYTICS.query({
      query:
        'SELECT COUNT(*) AS requests, SUM(rowsWritten) AS writes FROM events.d1BackendRequest WHERE timestamp >= $start',
      params: { start: midnight },
    }),
  );
}

async function population(env) {
  const row = await env.DB.prepare(
    `SELECT sharing_revision AS revision, notes,
    (SELECT restore_status FROM lifecycle_state WHERE id=1) AS state,
    (SELECT COUNT(*) FROM clients) AS clients, (SELECT COUNT(*) FROM client_emails) AS emails,
    (SELECT COUNT(*) FROM audit_events) AS audits FROM clients WHERE id=${client}`,
  ).first();
  verifyPopulation(row);
  return row;
}

async function checkCopy(env) {
  const blob = await env.RECOVERY.head(env.COPY_KEY);
  if (!blob || blob.size !== 6162705 || blob.customMetadata?.createdAt !== env.COPY_CREATED)
    throw new Error('copy_mismatch');
}

async function footprint(env) {
  const totals = {
    objects: 0,
    bytes: 0,
    liveMedia: 0,
    envelopes: 0,
    privateMedia: 0,
    manifests: 0,
    receipts: 0,
    other: 0,
  };
  for (const bucket of ['MEDIA', 'RECOVERY']) {
    let cursor;
    do {
      const page = await env[bucket].list({ limit: 1000, cursor });
      for (const { key, size } of page.objects) {
        let category = 'other';
        if (bucket === 'MEDIA') category = 'liveMedia';
        else if (key.startsWith('backups/')) category = 'envelopes';
        else if (key.startsWith('media-recovery/'))
          category = key.endsWith('/manifest.json') ? 'manifests' : 'privateMedia';
        else if (key.startsWith('client-deletions/')) category = 'receipts';
        totals[category] += size;
        totals.bytes += size;
        totals.objects++;
      }
      if (page.truncated && (!page.cursor || page.cursor === cursor))
        throw new Error('storage_inventory');
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  return totals;
}

async function command(env, action, extra = {}) {
  const response = await env.TARGET.fetch('https://disposable.invalid/recovery-copy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Rehearsal-Run': env.RUN },
    body: JSON.stringify({ action, ...extra }),
  });
  await response.arrayBuffer();
  return response.status;
}

async function github(path) {
  const response = await fetch('https://api.github.com/repos/' + repository + '/actions/' + path, {
    headers: {
      'User-Agent': 'Radiant-Images-rehearsal',
      Accept: 'application/vnd.github+json',
      'Cache-Control': 'no-cache',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('github_run_not_authorized');
  return response.json();
}

export class CapacityAlarm extends DurableObject {
  async status() {
    const record = await this.ctx.storage.get('record');
    return {
      state: record?.state ?? 'unarmed',
      alarm: await this.ctx.storage.getAlarm(),
      runId: record?.proof?.runId,
      receipt: await this.ctx.storage.get('receipt'),
    };
  }

  async preflight() {
    const [usage, row] = await Promise.all([
      measure(this.env),
      population(this.env),
      checkCopy(this.env),
    ]);
    if (row.state !== 0 || row.notes === marker) throw new Error('fixture_changed');
    return {
      usage,
      clients: row.clients,
      emails: row.emails,
      audits: row.audits,
      envelopeBytes: 6162705,
    };
  }

  async watch(sha) {
    if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha) || Date.now() >= scheduledAt)
      throw new Error('github_run_not_authorized');
    await this.ctx.storage.transaction(async (txn) => {
      const previous = await txn.get('record');
      if (previous) {
        if (previous.proof.sha !== sha) throw new Error('fixture_changed');
        return;
      }
      await txn.put('record', { state: 'awaiting-github', proof: { sha } });
      await txn.setAlarm(Date.now() + 15000);
    });
    return this.status();
  }

  async arm(proof) {
    if (
      !Number.isSafeInteger(proof.runId) ||
      proof.runId < 1 ||
      !/^[a-f0-9]{40}$/.test(proof.sha) ||
      Date.now() >= scheduledAt
    )
      throw new Error('github_run_not_authorized');
    verifyRun(await github('runs/' + proof.runId), proof);
    await this.preflight();
    if (await this.env.RECOVERY.head(resultKey)) throw new Error('fixture_changed');
    const row = await population(this.env);
    await this.ctx.storage.transaction(async (txn) => {
      const previous = await txn.get('record');
      if (
        previous?.state === 'armed' &&
        previous.proof.runId === proof.runId &&
        previous.proof.sha === proof.sha
      )
        return;
      if (previous?.state !== 'awaiting-github' || previous.proof.sha !== proof.sha)
        throw new Error('fixture_changed');
      await txn.put('record', { state: 'armed', proof, revision: row.revision, note: row.notes });
      await txn.setAlarm(scheduledAt);
    });
    return this.status();
  }

  async finish(record, outcome) {
    const receipt = {
      at: new Date().toISOString(),
      run: this.env.RUN,
      githubRun: record.proof.runId,
      ...outcome,
    };
    // Commit the terminal receipt first so an alarm retry can publish it without replaying the restore.
    await this.ctx.storage.transaction(async (txn) => {
      await txn.put('receipt', receipt);
      await txn.put('record', { state: outcome.state, proof: record.proof });
    });
    await this.env.RECOVERY.put(resultKey, JSON.stringify(receipt), {
      httpMetadata: { contentType: 'application/json' },
    });
  }

  async alarm() {
    const storage = this.ctx.storage;
    const record = await storage.get('record');
    if (!record) return;
    if (record.state === 'awaiting-github') {
      if (Date.now() >= scheduledAt) {
        await this.finish(record, { state: 'review', issue: 'github_run_not_authorized' });
        return;
      }
      // A matching push on the public repository is the signal; the GitHub runner needs no cloud credentials.
      try {
        const runs = await github('runs?event=push&per_page=100&head_sha=' + record.proof.sha);
        const match = runs.workflow_runs.find(
          (run) =>
            run.path === '.github/workflows/t066-capacity.yml' &&
            run.head_branch === 'ops/t066-20261126',
        );
        if (match?.status === 'completed') {
          if (match.conclusion !== 'success' || match.run_attempt !== 1) {
            await this.finish(
              { ...record, proof: { ...record.proof, runId: match.id } },
              { state: 'review', issue: 'github_run_not_authorized' },
            );
            return;
          }
          await this.arm({ ...record.proof, runId: match.id });
          return;
        }
      } catch {
        // A temporary GitHub or binding outage cannot authorize an import.
      }
      await storage.setAlarm(Math.min(scheduledAt, Date.now() + 60000));
      return;
    }
    const previous = await storage.get('receipt');
    if (previous) {
      await this.env.RECOVERY.put(resultKey, JSON.stringify(previous), {
        httpMetadata: { contentType: 'application/json' },
      });
      return;
    }
    if (record.state === 'claimed') {
      await this.finish(record, { state: 'review', issue: 'interrupted_after_claim' });
      return;
    }
    if (record.state !== 'armed') return;
    let usage;
    try {
      const now = Date.now();
      if (now < scheduledAt) {
        await storage.setAlarm(scheduledAt);
        return;
      }
      if (now >= expiresAt) throw new Error('outside_restore_window');
      await checkCopy(this.env);
      const before = await population(this.env);
      if (before.state !== 0 || before.notes !== record.note || before.revision !== record.revision)
        throw new Error('control_changed');
      usage = await measure(this.env);
      admit(Date.now(), usage);
    } catch (error) {
      if (
        Date.now() + 60000 < expiresAt &&
        !['fixture_changed', 'control_changed', 'copy_mismatch', 'daily_quota'].includes(
          error.message,
        )
      ) {
        await storage.setAlarm(Date.now() + 60000);
        return;
      }
      await this.finish(record, {
        state: 'review',
        usage,
        issue: codes.has(error.message) ? error.message : 'preflight_unavailable',
      });
      return;
    }
    // No code path resubmits an import after this durable claim.
    await storage.put('record', { ...record, state: 'claimed' });
    let outcome;
    try {
      const changed = await this.env.DB.prepare(
        `UPDATE clients SET notes=? WHERE id=${client} AND sharing_revision=? AND notes IS ?`,
      )
        .bind(marker, record.revision, record.note)
        .run();
      if (changed.meta.changes !== 1) throw new Error('control_changed');
      const at = new Date(Date.parse(this.env.COPY_CREATED) + 28 * 86400000).toISOString();
      if (
        (await command(this.env, 'restore', { key: this.env.COPY_KEY, at })) !== 500 ||
        (await population(this.env)).state !== 1
      )
        throw new Error('day28_not_refused');
      if ((await command(this.env, 'reopen')) === 200 || (await population(this.env)).state !== 1)
        throw new Error('failed_restore_reopened');
      if ((await command(this.env, 'restore', { key: this.env.COPY_KEY })) !== 200)
        throw new Error('import_unverified');
      const restored = await population(this.env);
      if (
        restored.state !== 2 ||
        restored.notes !== record.note ||
        restored.revision === record.revision
      )
        throw new Error('import_unverified');
      if ((await command(this.env, 'reopen')) !== 200 || (await population(this.env)).state !== 0)
        throw new Error('reopen_unverified');
      outcome = {
        state: 'verified',
        usage,
        counts: expected,
        day28Refused: true,
        matchedPriorNote: true,
        revisionRenewed: true,
        footprint: await footprint(this.env),
      };
    } catch (error) {
      outcome = {
        state: 'review',
        usage,
        issue: codes.has(error.message) ? error.message : 'provider_result_unverified',
      };
    }
    await this.finish(record, outcome);
  }
}

export default {
  async fetch(request, env) {
    // This operator has no public routes, preview URLs, or workers.dev address.
    const alarm = env.ALARM.getByName(env.RUN);
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/status') return Response.json(await alarm.status());
    if (request.method === 'GET' && path === '/preflight')
      return Response.json(await alarm.preflight());
    if (request.method === 'POST' && path === '/watch')
      return Response.json(await alarm.watch((await request.json()).sha));
    return new Response(null, { status: 404 });
  },
};
