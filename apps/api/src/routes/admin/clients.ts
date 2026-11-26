import { Hono } from 'hono';
import { ulid } from 'ulid';
import { z } from 'zod';
import {
  legacyClientInputSchema,
  clientInputSchema,
  clientUpdateSchema,
  idSchema,
} from '@radiant/shared';
import type { AppEnv } from '../../env';
import type { Runtime } from '../../services/runtime';
import { ApiFault, validate, jsonBody } from '../../middleware/validate';
import { auditedMutation } from '../../services/mutation';
import { getClient, getEditableClient, clientDetail, listClients } from '../../services/clients';
import { unavailableCategory } from '../../services/categories';
import { ensureDeletionLedger, deleteClient } from '../../services/clientDeletion';
export function clientRoutes(runtime: Runtime) {
  const app = new Hono<AppEnv>();
  app.get('/', async (c) => {
    const query = validate(z.string().trim().max(200), c.req.query('q') ?? '');
    return c.json(await listClients(c.env.DB, query));
  });
  app.post('/', async (c) => {
    const input = validate(clientInputSchema, await jsonBody(c.req.raw));
    await ensureDeletionLedger(c.env);
    const id = ulid(),
      now = runtime.now().toISOString();
    const created = await auditedMutation(
      c.env.DB,
      [
        c.env.DB.prepare(
          'INSERT INTO clients (id,first_name,last_name,email,phone,session_type_id,session_date,notes,created_at,updated_at) SELECT ?,?,?,?,?,id,?,?,?,? FROM categories WHERE id=? AND offer_for_inquiries=1',
        ).bind(
          id,
          input.firstName,
          input.lastName,
          input.email,
          input.phone,
          input.sessionDate,
          input.notes,
          now,
          now,
          input.sessionTypeId,
        ),
      ],
      {
        actor: c.get('owner').email,
        action: 'client.created',
        entityType: 'client',
        entityId: id,
        outcome: 'ok',
        requestId: c.get('requestId'),
      },
      {
        skipUnchanged: true,
        after: [
          c.env.DB.prepare(
            'INSERT INTO client_checklist_state (client_id,item_id,completed_at) SELECT c.id,i.id,NULL FROM clients c CROSS JOIN checklist_items i WHERE c.id=?',
          ).bind(id),
        ],
      },
    );
    if (!created) throw unavailableCategory('sessionTypeId');
    return c.json(await getClient(c.env.DB, id), 201);
  });
  app.get('/:id', async (c) =>
    c.json(await clientDetail(c.env.DB, validate(idSchema, c.req.param('id')), runtime.now())),
  );
  app.put('/:id', async (c) => {
    const id = validate(idSchema, c.req.param('id'));
    const body = await jsonBody(c.req.raw);
    if (legacyClientInputSchema.safeParse(body).success)
      throw new ApiFault(
        400,
        'client_form_updated',
        'Your changes were not saved. Keep this tab open. Open the current client record in a new tab, review its details and copy only the edits you want to save.',
      );
    const { expectedRevision, ...input } = validate(clientUpdateSchema, body);
    const previous = await getEditableClient(c.env.DB, id);
    const conflict = () =>
      new ApiFault(
        409,
        'session_share_changed',
        'This client changed. Review the current details before saving.',
      );
    if (previous.sharingRevision !== expectedRevision) throw conflict();
    if (
      (Object.keys(input) as (keyof typeof input)[]).every((key) => input[key] === previous[key])
    ) {
      const { sharingRevision: _revision, ...client } = previous;
      return c.json(client);
    }
    const revision = crypto.randomUUID().replaceAll('-', '');
    const closeLink = previous.email.trim().toLowerCase() !== input.email.trim().toLowerCase();
    const changed = await auditedMutation(
      c.env.DB,
      [
        c.env.DB.prepare(
          `UPDATE clients SET first_name=?,last_name=?,email=?,phone=?,session_type_id=?,session_date=?,notes=?,updated_at=?,sharing_revision=?
           WHERE id=? AND sharing_revision=? AND (session_type_id=? OR EXISTS(SELECT 1 FROM categories WHERE id=? AND offer_for_inquiries=1))`,
        ).bind(
          input.firstName,
          input.lastName,
          input.email,
          input.phone,
          input.sessionTypeId,
          input.sessionDate,
          input.notes,
          runtime.now().toISOString(),
          revision,
          id,
          expectedRevision,
          input.sessionTypeId,
          input.sessionTypeId,
        ),
      ],
      {
        actor: c.get('owner').email,
        action: 'client.edited',
        entityType: 'client',
        entityId: id,
        outcome: 'ok',
        requestId: c.get('requestId'),
      },
      {
        skipUnchanged: true,
        after: closeLink
          ? [
              c.env.DB.prepare(
                `DELETE FROM client_session_links WHERE client_id=? AND EXISTS(SELECT 1 FROM clients WHERE id=? AND sharing_revision=?)
         AND NOT EXISTS(SELECT 1 FROM client_session_details WHERE client_id=? AND recipient_email IS NOT NULL)`,
              ).bind(id, id, revision, id),
            ]
          : [],
      },
    );
    if (!changed) {
      if ((await getEditableClient(c.env.DB, id)).sharingRevision !== expectedRevision)
        throw conflict();
      throw unavailableCategory('sessionTypeId');
    }
    return c.json(await getClient(c.env.DB, id));
  });
  app.delete('/:id', async (c) => {
    await deleteClient(
      c.env,
      validate(idSchema, c.req.param('id')),
      runtime.now(),
      c.get('owner').email,
      c.get('requestId'),
    );
    return c.body(null, 204);
  });
  return app;
}
