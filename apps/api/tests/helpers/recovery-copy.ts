import { env } from 'cloudflare:workers';
import { ensureDeletionLedger } from '../../src/services/clientDeletion';

type Cell = string | number | null;
type Row = Record<string, Cell>;
export const recoveryTime = new Date('2026-11-14T12:00:00.000Z');
export const recoveryClientId = '01K00000000000000000000002';
export const recoveryKey = 'backups/01K00000000000000000000090.json';
export const recoveryLifetime = 28 * 86_400_000;

// Freeze the original wire manifest independently of the backup writer and ORM.
const commonTables = [
  'site_config',
  'page_content',
  'faq_entries',
  'banners',
  'pricing_revisions',
  'pricing_packages',
  'pricing_publication',
  'email_templates',
  'checklist_items',
  'questionnaire_questions',
  'audit_events',
] as const;

export async function recoverySnapshot(version: 1 | 2) {
  const { data: ledger } = await ensureDeletionLedger(env);
  const commonRows = await env.DB.batch<Row>(
    commonTables.map((name) => env.DB.prepare(`SELECT * FROM "${name}"`)),
  );
  const tables: Record<string, Row[]> = Object.fromEntries(
    commonTables.map((name, i) => [name, commonRows[i]!.results]),
  );
  for (const name of [
    'gallery_images',
    'client_checklist_state',
    'questionnaire_invites',
    'questionnaire_responses',
    'client_emails',
  ])
    tables[name] = [];
  const at = recoveryTime.toISOString();
  const client = {
    id: recoveryClientId,
    first_name: 'Synthetic',
    last_name: 'Retained',
    email: 'retained@example.invalid',
    phone: null,
    session_date: null,
    notes: 'Saved at capture',
    created_at: at,
    updated_at: at,
  };
  if (version === 1) {
    tables.clients = [{ ...client, shoot_type: 'family' }];
  } else {
    const categories = ['Maternity', 'Newborn', 'Family'].map((name, i) => ({
      id: `01K0000000000000000000000${i + 1}`,
      name,
      normalized_name: name.toLowerCase(),
      service_key: name.toLowerCase(),
      sort_order: i,
      show_in_portfolio: 1,
      offer_for_inquiries: 1,
    }));
    tables.categories = categories;
    tables.clients = [
      {
        ...client,
        session_type_id: categories[2]!.id,
        sharing_revision: 'a'.repeat(32),
      },
    ];
    const sections = [
      'categories',
      'testimonials',
      'home',
      'descriptions',
      'social',
      'pricing',
      'faq',
      'about',
      'maternity',
      'newborn',
      'family',
    ];
    tables.site_content = [
      {
        id: 1,
        hero_image_id: null,
        home_intro_md: 'Independently captured introduction.',
        service_area: 'Test studio',
        social_links: '[]',
        description_overrides: '{}',
        updated_at: at,
        ...Object.fromEntries(
          sections.map((section, i) => [
            `${section}_revision`,
            (i + 1).toString(16).padStart(32, '0'),
          ]),
        ),
      },
    ];
    tables.testimonials = [];
    tables.client_session_details = [
      {
        client_id: recoveryClientId,
        client_message: 'Saved private session details',
        recipient_email: null,
        updated_at: at,
      },
    ];
  }
  return {
    version,
    createdAt: at,
    expiresAt: new Date(recoveryTime.getTime() + recoveryLifetime).toISOString(),
    ledgerId: ledger.ledgerId,
    generation: ledger.generation,
    tables,
  };
}

export async function putRecoverySnapshot(snapshot: Awaited<ReturnType<typeof recoverySnapshot>>) {
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  await env.RECOVERY.put(recoveryKey, JSON.stringify({ sha256, snapshot }));
}
