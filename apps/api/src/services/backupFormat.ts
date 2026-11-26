import { SERVICE_CATEGORY_IDS, SHOOT_TYPES } from '@radiant/shared';

export type Row = Record<string, string | number | null>;
export type Tables = Record<string, Row[]>;
export type Version = 1 | 2;
export const revisionColumns = [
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
].map((section) => section + '_revision');
export const freshRevision = () => crypto.randomUUID().replaceAll('-', '');
// These column lists describe the recovery wire formats. Keep earlier versions readable.
const v1 = {
  site_config:
    'id inquiry_recipient sender_address public_contact_email shoot_locations referral_sources timezone updated_at',
  page_content: 'page intro_md how_it_works updated_at',
  faq_entries: 'id question answer sort_order created_at updated_at',
  gallery_images:
    'id tag alt_text sort_order width height original_mime original_bytes original_width original_height created_at updated_at',
  banners: 'id message link_url starts_at ends_at created_at updated_at',
  pricing_revisions: 'id published_at created_by',
  pricing_packages: 'id revision_id shoot_type sort_order name price_cents description inclusions',
  pricing_publication: 'id current_revision_id',
  email_templates: 'id name subject body sort_order created_at updated_at',
  checklist_items: 'id label sort_order created_at updated_at',
  questionnaire_questions: 'id prompt kind options required sort_order created_at updated_at',
  clients:
    'id first_name last_name email phone shoot_type session_date notes created_at updated_at',
  client_checklist_state: 'client_id item_id completed_at',
  questionnaire_invites:
    'id client_id token_hash questions_snapshot sent_at expires_at submitted_at',
  questionnaire_responses: 'invite_id answers submitted_at',
  client_emails:
    'id client_id template_id questionnaire_invite_id subject body gmail_message_id sent_at',
  audit_events: 'id at actor action entity_type entity_id outcome request_id detail',
};
const v2 = {
  ...v1,
  categories:
    'id name normalized_name service_key sort_order show_in_portfolio offer_for_inquiries',
  gallery_images:
    'id category_id alt_text sort_order width height original_mime original_bytes original_width original_height created_at updated_at',
  site_content:
    'id hero_image_id home_intro_md service_area social_links description_overrides updated_at categories_revision testimonials_revision home_revision descriptions_revision social_revision pricing_revision faq_revision about_revision maternity_revision newborn_revision family_revision',
  testimonials: 'id quote attribution sort_order permission_confirmed_at',
  clients:
    'id first_name last_name email phone session_type_id sharing_revision session_date notes created_at updated_at',
  client_session_details: 'client_id client_message recipient_email updated_at',
};

export function manifest(version: Version) {
  const fields: Record<string, string> = version === 1 ? v1 : v2;
  // Owners of foreign keys follow the rows they reference.
  const order =
    version === 1
      ? Object.keys(v1)
      : [
          'categories',
          ...Object.keys(v1),
          'site_content',
          'testimonials',
          'client_session_details',
        ];
  return order.map((name) => ({ name, columns: fields[name]!.split(' ') }));
}
export async function databaseVersion(db: D1Database): Promise<Version> {
  const columns = (await db.prepare('PRAGMA table_info(clients)').all<{ name: string }>()).results;
  if (columns.some((c) => c.name === 'session_type_id')) return 2;
  if (columns.some((c) => c.name === 'shoot_type')) return 1;
  throw new Error('backup_schema_unknown');
}
export function validateManifest(tables: Tables, version: Version) {
  const expected = manifest(version);
  if (
    Object.keys(tables).length !== expected.length ||
    expected.some((t) => !Object.hasOwn(tables, t.name))
  )
    throw new Error('backup_tables_invalid');
  for (const { name, columns } of expected) {
    for (const row of tables[name]!) {
      if (Object.keys(row).length !== columns.length || columns.some((c) => !Object.hasOwn(row, c)))
        throw new Error('backup_columns_invalid');
    }
  }
  if (version === 1) {
    for (const row of tables.clients!) serviceId(row.shoot_type);
    for (const row of tables.gallery_images!) if (row.tag !== 'general') serviceId(row.tag);
  } else {
    if (tables.site_content!.length !== 1 || tables.site_content![0]!.id !== 1)
      throw new Error('backup_site_content_invalid');
    for (const key of SHOOT_TYPES) {
      if (
        !tables.categories!.some(
          (row) => row.service_key === key && row.id === SERVICE_CATEGORY_IDS[key],
        )
      )
        throw new Error('backup_category_unknown');
    }
  }
}
function serviceId(value: unknown) {
  const key = SHOOT_TYPES.find((key) => key === value);
  if (!key) throw new Error('backup_category_unknown');
  return SERVICE_CATEGORY_IDS[key];
}
export function convertLegacy(tables: Tables, at: string): Tables {
  const categories = SHOOT_TYPES.map((key, index) => ({
    id: SERVICE_CATEGORY_IDS[key],
    name: key.charAt(0).toUpperCase() + key.slice(1),
    normalized_name: key,
    service_key: key,
    sort_order: index,
    show_in_portfolio: 1,
    offer_for_inquiries: 1,
  }));
  return {
    ...tables,
    categories,
    clients: tables.clients!.map(({ shoot_type, ...row }) => ({
      ...row,
      session_type_id: serviceId(shoot_type),
      sharing_revision: freshRevision(),
    })),
    gallery_images: tables.gallery_images!.map(({ tag, ...row }) => ({
      ...row,
      category_id: tag === 'general' ? null : serviceId(tag),
    })),
    site_content: [
      {
        id: 1,
        hero_image_id: null,
        home_intro_md: 'Photography by Rebekah, celebrating the people and moments you hold close.',
        service_area: 'Connecticut',
        social_links: '[]',
        description_overrides: '{}',
        updated_at: at,
        ...Object.fromEntries(revisionColumns.map((column) => [column, freshRevision()])),
      },
    ],
    testimonials: [],
    client_session_details: [],
  };
}
