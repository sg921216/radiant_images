import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parse } from 'yaml';
import * as shared from '../../packages/shared/src';
import {
  assertContract,
  checkApplicableDeclarations,
  createContractValidator,
} from '../../apps/api/tests/helpers/contracts';
import { clientInputSchema } from '../../packages/shared/src/schemas/client';
import { siteConfigSchema } from '../../packages/shared/src/schemas/config';
import { bootstrapSchema, galleryImageSchema } from '../../packages/shared/src/schemas/content';
import { inquirySchema } from '../../packages/shared/src/schemas/inquiry';
import { pricingDraftSchema } from '../../packages/shared/src/schemas/pricing';
import {
  publishedSocialProfileSchema,
  socialProfileSchema,
} from '../../packages/shared/src/schemas/siteContent';

type Reference = { $ref: string };
type WriteOperation = {
  requestBody: { content: { 'application/json': { schema: Reference } } };
  parameters?: Reference[];
  responses: Record<string, Reference>;
};
const contract = parse(
  readFileSync('specs/002-radiant-images-v1-intent/contracts/openapi.yaml', 'utf8'),
) as {
  components: { schemas: Record<string, object> };
  paths: Record<string, Record<string, WriteOperation>>;
};
const schemaId = 'urn:radiant:feature-contract';
const validator = createContractValidator();
validator.addSchema({ components: contract.components, paths: contract.paths }, schemaId);

const { v1BootstrapSchema: v1Reader, clientUpdateSchema: clientUpdateReader } = shared;

function accepts(reference: string, value: unknown) {
  return validator.validate(schemaId + reference, value);
}

const publicSettings = {
  shootLocations: ['Studio'],
  referralSources: ['Search'],
  timezone: 'America/New_York',
  publicContactEmail: 'studio@example.invalid',
};
const deliverySettings = {
  inquiryRecipient: 'recipient@example.invalid',
  senderAddress: 'sender@example.invalid',
};

function derivativeUrls(id: string) {
  const base = `https://studio.example.invalid/images/${id}`;
  return { full: `${base}/full`, card: `${base}/card`, thumb: `${base}/thumb` };
}

test('the predecessor publication agrees with the shipped six-field reader', async () => {
  const path =
    '#/paths/~1public~1001~1bootstrap/get/responses/200/content/application~1json/schema';
  const id = '0'.repeat(26);
  const time = '2026-11-20T12:00:00Z';
  const photo = {
    id,
    altText: 'Studio flowers',
    sortOrder: 0,
    width: 800,
    height: 600,
    tag: 'general',
    urls: derivativeUrls(id),
  };
  const banner = { id, message: 'Studio hours', linkUrl: null, startsAt: time, endsAt: time };
  const step = { title: 'Prepare', body: 'Bring a change of clothes.' };
  const page = { page: 'family', introMd: '', howItWorks: [step] };
  const faq = { id, question: 'Where is the studio?', answer: 'Connecticut.', sortOrder: 0 };
  const pkg = {
    id,
    shootType: 'family',
    sortOrder: 0,
    name: 'Family portrait',
    priceCents: 25000,
    description: '',
    inclusions: ['A studio sitting'],
  };
  const pricing = { revisionId: id, publishedAt: time, packages: [pkg] };
  const snapshot = {
    banner,
    config: publicSettings,
    gallery: [photo],
    pages: [page],
    faq: [faq],
    pricing,
  };
  expect(bootstrapSchema.safeParse(snapshot).success).toBe(true);
  expect(accepts(path, snapshot)).toBe(true);
  const checkReply = (value: unknown) =>
    assertContract(
      contract,
      '/public/001/bootstrap',
      'get',
      Response.json(value, {
        headers: { 'Cache-Control': 'public, max-age=0, s-maxage=20, must-revalidate' },
      }),
    );
  await checkReply(snapshot);
  const invalidZone = { ...snapshot, config: { ...publicSettings, timezone: 'Unknown/Studio' } };
  await expect(checkReply(invalidZone)).rejects.toThrow(/legacy bootstrap/i);
  const invalid = {
    'extra FAQ field': { faq: [{ ...faq, extra: true }] },
    'empty FAQ answer': { faq: [{ ...faq, answer: '' }] },
    'empty FAQ question': { faq: [{ ...faq, question: '' }] },
    'unexpected banner field': { banner: { ...banner, extra: true } },
    'invalid photo ID': { gallery: [{ ...photo, id: 'photo' }] },
    'unexpected page field': { pages: [{ ...page, extra: true }] },
    'unexpected instruction field': {
      pages: [{ ...page, howItWorks: [{ ...step, extra: true }] }],
    },
    'unexpected pricing field': { pricing: { ...pricing, extra: true } },
    'invalid published package ID': {
      pricing: { ...pricing, packages: [{ ...pkg, id: 'package' }] },
    },
    'empty package inclusion': {
      pricing: { ...pricing, packages: [{ ...pkg, inclusions: [''] }] },
    },
    'duplicate studio locations': {
      config: { ...publicSettings, shootLocations: ['Studio', 'Studio'] },
    },
  };
  for (const [label, change] of Object.entries(invalid)) {
    const response = { ...snapshot, ...change };
    expect(bootstrapSchema.safeParse(response).success, label).toBe(false);
    expect(accepts(path, response), label).toBe(false);
  }
});

test('the owner page read declares its invalid page key in the V1 contract', () => {
  checkApplicableDeclarations(contract);
  const path =
    '#/paths/~1admin~1pages~1%7Bpage%7D/get/responses/400/content/application~1json/schema';
  const error = {
    code: 'validation_failed',
    message: 'Choose a copy page.',
    fields: { page: 'Unknown page.' },
  };
  expect(accepts(path, { error })).toBe(true);
  expect(accepts(path, { error: { ...error, fields: {} } })).toBe(false);
  expect(accepts(path, { error: { ...error, code: 'not_found' } })).toBe(false);
});

test.each([
  ['view', '404'],
  ['request-code', '404'],
  ['verify', '404'],
  ['forget', '404'],
  ['view', '429'],
  ['request-code', '429'],
  ['verify', '429'],
  ['request-code', '502'],
  ['request-code', '504'],
])('client session %s must declare its %s response', (operation, status) => {
  const path = '/client-session/' + operation;
  const altered = structuredClone(contract);
  delete altered.paths[path]!.post!.responses[status];
  expect(() => checkApplicableDeclarations(altered)).toThrow(
    `Missing applicable response: post ${path} ${status}`,
  );
});

test.each([
  ['📷'.repeat(40), true],
  ['📷'.repeat(40) + 'A', false],
  [' ', false],
])(
  'social profile labels follow the same character limit on input and publication',
  (label, valid) => {
    const profile = { id: '0'.repeat(26), label, url: 'https://studio.example.invalid/' };
    expect(accepts('#/components/schemas/SocialLinksInput', [profile])).toBe(valid);
    expect(accepts('#/components/schemas/SocialLinks', [profile])).toBe(valid);
    expect(socialProfileSchema.safeParse(profile).success).toBe(valid);
    expect(publishedSocialProfileSchema.safeParse(profile).success).toBe(valid);
  },
);

test.each([
  ['https://social.example.invalid/@radiant', true],
  ['https://social.example.invalid/@josé', true],
  ['https://social.example.invalid/@jos%C3%A9', true],
  ['https://social.example.invalid:65535/profile', true],
  ['https://social.example.invalid:65536/profile', false],
  ['https://social.example.invalid:8443/profile?handle=@radiant#work', true],
  ['https://[2001:db8::1]/studio', true],
  ['https://name@social.example.invalid/studio', false],
  ['https://name:pass@social.example.invalid/studio', false],
  ['https://@social.example.invalid/studio', false],
  ['https:///studio', false],
  ['https://:443/studio', false],
  ['http://social.example.invalid/studio', false],
] as const)('social profile destination %s has the expected eligibility', (url, expected) => {
  const profile = { id: '0'.repeat(26), label: 'Studio portfolio', url };
  const input = contract.paths['/admin/social-links']!.put!.requestBody.content['application/json'];
  expect(accepts(input.schema.$ref, [profile])).toBe(expected);
  expect(socialProfileSchema.safeParse(profile).success).toBe(expected);
});

test('a pasted international profile handle produces a reusable public link', () => {
  const profile = {
    id: '0'.repeat(26),
    label: 'Portraits',
    url: 'https://social.example.invalid/@josé',
  };
  const saved = socialProfileSchema.parse(profile);
  expect(saved.url).toBe('https://social.example.invalid/@jos%C3%A9');
  expect(publishedSocialProfileSchema.parse(saved)).toEqual(saved);
  expect(publishedSocialProfileSchema.safeParse(profile).success).toBe(false);
  const published =
    '#/paths/~1admin~1social-links/put/responses/200/content/application~1json/schema';
  expect(accepts(published, [saved])).toBe(true);
  expect(accepts(published, [profile])).toBe(false);
});

test.each([
  '#/components/schemas/LegacyBootstrap/properties/config',
  '#/paths/~1public~1v1~1bootstrap/get/responses/200/content/application~1json/schema/properties/config',
])('public bootstrap config at %s rejects each private delivery field', (schema) => {
  expect(accepts(schema, publicSettings)).toBe(true);
  expect(bootstrapSchema.shape.config.safeParse(publicSettings).success).toBe(true);
  for (const [key, value] of Object.entries(deliverySettings)) {
    const config = { ...publicSettings, [key]: value };
    expect(accepts(schema, config)).toBe(false);
    expect(bootstrapSchema.shape.config.safeParse(config).success).toBe(false);
  }
});

test('legacy and V1 bootstrap routes validate gallery shapes and derivative URLs', async () => {
  const archived = '#/paths/~1public~1bootstrap/get/responses/200/content/application~1json/schema';
  const legacy =
    '#/paths/~1public~1001~1bootstrap/get/responses/200/content/application~1json/schema';
  const current =
    '#/paths/~1public~1v1~1bootstrap/get/responses/200/content/application~1json/schema';
  const id = '0'.repeat(26);
  const photo = {
    id,
    altText: 'A flower in the studio',
    sortOrder: 0,
    width: 800,
    height: 600,
    urls: derivativeUrls(id),
  };
  const snapshot = {
    banner: null,
    config: publicSettings,
    pages: [],
    faq: [],
    pricing: { revisionId: id, publishedAt: '2026-11-20T12:00:00.000Z', packages: [] },
  };
  const legacyPhoto = { ...photo, tag: 'general' };
  const legacySnapshot = { ...snapshot, gallery: [legacyPhoto] };
  const boundedGallery = [
    { ...legacyPhoto, tag: 'family' },
    { ...legacyPhoto, id: '1'.repeat(26), sortOrder: 1, urls: derivativeUrls('1'.repeat(26)) },
  ];
  for (const gallery of [boundedGallery, boundedGallery.slice(1)]) {
    const bounded = { ...snapshot, gallery };
    expect(accepts(legacy, bounded)).toBe(true);
    expect(bootstrapSchema.safeParse(bounded).success).toBe(true);
  }
  expect(accepts(archived, legacySnapshot)).toBe(false);
  expect(accepts(archived, { ...snapshot, gallery: [] })).toBe(true);
  const services = ['maternity', 'newborn', 'family'];
  const pages = ['home', ...services, 'about', 'faq', 'contact', 'portfolio'];
  const currentSnapshot = {
    ...snapshot,
    gallery: [{ ...photo, categoryId: null }],
    categories: services.map((serviceKey, sortOrder) => ({
      id: String(sortOrder).padStart(26, '0'),
      name: serviceKey,
      serviceKey,
      sortOrder,
      showInPortfolio: true,
      offerForInquiries: true,
    })),
    home: { heroImageId: null, homeIntroMd: 'Welcome to the studio.', serviceArea: 'Connecticut' },
    testimonials: [],
    socialLinks: [],
    pageDescriptions: Object.fromEntries(pages.map((page) => [page, ''])),
  };
  for (const [key, value] of Object.entries(deliverySettings)) {
    const config = { ...publicSettings, [key]: value };
    expect(accepts(legacy, { ...legacySnapshot, config })).toBe(false);
    expect(bootstrapSchema.safeParse({ ...legacySnapshot, config }).success).toBe(false);
    expect(accepts(current, { ...currentSnapshot, config })).toBe(false);
    expect(v1Reader.safeParse({ ...currentSnapshot, config }).success).toBe(false);
  }
  expect.soft(v1Reader.safeParse(currentSnapshot).success).toBe(true);
  const publishedPhoto = currentSnapshot.gallery[0]!;
  for (const extra of [
    { ...publishedPhoto, permissionNote: 'fixture' },
    {
      ...publishedPhoto,
      urls: { ...publishedPhoto.urls, original: 'https://studio.example.invalid/original' },
    },
  ]) {
    const invalid = { ...currentSnapshot, gallery: [extra] };
    expect(accepts(current, invalid)).toBe(false);
    expect(v1Reader.safeParse(invalid).success).toBe(false);
  }
  for (const [path, response] of [
    [legacy, legacySnapshot],
    [current, currentSnapshot],
  ] as const) {
    expect(accepts(path, response)).toBe(true);
    expect(accepts(path, { ...response, gallery: [] })).toBe(true);
  }
  expect(
    accepts(current, { ...currentSnapshot, home: { ...currentSnapshot.home, homeIntroMd: '' } }),
  ).toBe(false);
  for (const [path, response, sample] of [
    [legacy, legacySnapshot, legacyPhoto],
    [current, currentSnapshot, currentSnapshot.gallery[0]!],
  ] as const) {
    const photos = Array.from({ length: 61 }, (_, i) => ({
      ...sample,
      id: String(i).padStart(26, '0'),
      urls: derivativeUrls(String(i).padStart(26, '0')),
      sortOrder: i,
    }));
    for (const count of [60, 61]) {
      const snapshot = { ...response, gallery: photos.slice(0, count) };
      expect(accepts(path, snapshot)).toBe(count === 60);
      if (path === legacy) expect(bootstrapSchema.safeParse(snapshot).success).toBe(count === 60);
      else expect.soft(v1Reader.safeParse(snapshot).success).toBe(count === 60);
    }
  }
  for (const [route, response, sample] of [
    ['/public/001/bootstrap', legacySnapshot, legacyPhoto],
    ['/public/v1/bootstrap', currentSnapshot, currentSnapshot.gallery[0]!],
  ] as const) {
    const checkPhoto = (urls: typeof photo.urls) =>
      assertContract(
        contract,
        route,
        'GET',
        Response.json(
          { ...response, gallery: [{ ...sample, urls }] },
          {
            headers: { 'Cache-Control': 'public, max-age=0, s-maxage=20, must-revalidate' },
          },
        ),
      );
    await checkPhoto(photo.urls);
    await expect(checkPhoto({ ...photo.urls, full: photo.urls.card })).rejects.toThrow(
      /derivative/i,
    );
    await expect(
      checkPhoto({ ...photo.urls, thumb: derivativeUrls('1'.repeat(26)).thumb }),
    ).rejects.toThrow(/derivative/i);
  }
  expect(accepts(current, legacySnapshot)).toBe(false);
  expect(accepts(legacy, currentSnapshot)).toBe(false);
  expect(
    accepts(legacy, { ...legacySnapshot, gallery: [{ ...legacyPhoto, categoryId: null }] }),
  ).toBe(false);
});

test('pricing drafts accept packages without IDs and published revisions require IDs', () => {
  const write =
    contract.paths['/admin/pricing']!.put!.requestBody.content['application/json'].schema.$ref;
  const published = '#/paths/~1admin~1pricing/put/responses/200/content/application~1json/schema';
  const packages = ['maternity', 'newborn', 'family'].map((shootType) => ({
    shootType,
    sortOrder: 0,
    name: 'Studio session',
    priceCents: 25000,
    description: '',
    inclusions: ['Portrait session'],
  }));
  const withIds = packages.map((pkg, i) => ({ ...pkg, id: String(i).padStart(26, '0') }));
  for (const draft of [{ packages }, { packages: withIds }]) {
    expect(pricingDraftSchema.safeParse(draft).success).toBe(true);
    expect(accepts(write, draft)).toBe(true);
  }
  for (const [position, valid] of [
    [0, false],
    [1, true],
  ] as const) {
    const draft = {
      packages: [...packages, { ...packages[0]!, name: 'Second session', sortOrder: position }],
    };
    expect(pricingDraftSchema.safeParse(draft).success).toBe(valid);
    expect(accepts(write, draft)).toBe(valid);
  }
  for (const missing of packages) {
    const remaining = packages.filter((pkg) => pkg.shootType !== missing.shootType);
    const draft = { packages: [...remaining, { ...remaining[0]!, sortOrder: 1 }] };
    expect(pricingDraftSchema.safeParse(draft).success).toBe(false);
    expect(accepts(write, draft), `Missing ${missing.shootType} pricing`).toBe(false);
  }
  const extraField = { packages, extra: true };
  expect(pricingDraftSchema.safeParse(extraField).success).toBe(false);
  expect(accepts(write, extraField)).toBe(false);
  const revision = { revisionId: '0'.repeat(26), publishedAt: '2026-11-20T12:00:00Z' };
  const name = 'A'.repeat(60);
  const unicodeName = '𠮷'.repeat(60);
  for (const [raw, valid] of [
    [name, true],
    [` ${name} `, true],
    [`${name}A`, false],
    ['   ', false],
    [` ${unicodeName} `, true],
    [`${unicodeName}A`, false],
  ] as const) {
    const draft = { packages: packages.map((pkg) => ({ ...pkg, name: raw })) };
    expect(accepts(write, draft)).toBe(valid);
    const checked = pricingDraftSchema.safeParse(draft);
    expect(checked.success).toBe(valid);
    if (checked.success) expect(checked.data.packages[0]!.name).toBe(raw.trim());
  }
  for (const raw of [name, unicodeName, ' Studio ']) {
    const result = { ...revision, packages: withIds.map((pkg) => ({ ...pkg, name: raw })) };
    expect(accepts(published, result)).toBe(raw === raw.trim());
    expect(bootstrapSchema.shape.pricing.safeParse(result).success).toBe(raw === raw.trim());
  }
  expect(accepts(published, { ...revision, packages })).toBe(false);
  expect(accepts(published, { ...revision, packages: withIds })).toBe(true);
});

test('the image response contract requires bounded freshness for public portraits', async () => {
  const route = '/images/{id}/{variant}';
  const check = (cache?: string) =>
    assertContract(
      contract,
      route,
      'GET',
      new Response(null, {
        headers: cache ? { 'Cache-Control': cache } : {},
      }),
    );
  await expect(check()).rejects.toThrow(/Missing contract header/);
  await expect(check('public, max-age=31536000, immutable')).rejects.toThrow(
    /Invalid contract header/,
  );
  await check('public, max-age=20, must-revalidate');
});

test('public gallery photographs expose only the published fields and three derivative URLs', () => {
  const id = '0'.repeat(26);
  const urls = derivativeUrls(id);
  const photo = {
    id,
    categoryId: null,
    altText: 'Two hands holding a flower',
    sortOrder: 0,
    width: 800,
    height: 600,
    urls,
  };
  const image = '#/components/schemas/GalleryImage';
  expect(accepts(image, photo)).toBe(true);
  expect(galleryImageSchema.shape.urls.safeParse(urls).success).toBe(true);
  const extraUrl = { ...urls, original: 'https://studio.example.invalid/private' };
  expect(galleryImageSchema.shape.urls.safeParse(extraUrl).success).toBe(false);
  expect(accepts(image, { ...photo, urls: extraUrl })).toBe(false);
  expect(accepts(image, { ...photo, permissionNotes: 'synthetic marker' })).toBe(false);
});

test('admin config requires both delivery fields and rejects unknown fields', () => {
  const read = '#/paths/~1admin~1config/get/responses/200/content/application~1json/schema';
  const write =
    contract.paths['/admin/config']!.put!.requestBody.content['application/json'].schema.$ref;
  const config = { ...publicSettings, ...deliverySettings };
  for (const [value, expected] of [
    [config, true],
    [{ ...publicSettings, senderAddress: config.senderAddress }, false],
    [{ ...publicSettings, inquiryRecipient: config.inquiryRecipient }, false],
    [{ ...config, unexpected: true }, false],
  ] as const) {
    expect(accepts(read, value)).toBe(expected);
    expect(accepts(write, value)).toBe(expected);
    expect(siteConfigSchema.safeParse(value).success).toBe(expected);
  }
});

const inquiry = {
  firstName: 'Test',
  lastName: 'Client',
  email: 'client@example.invalid',
  contactMethod: 'email',
  sessionTypeId: '0'.repeat(26),
  turnstileToken: 'test-challenge',
};
const wire =
  contract.paths['/inquiries']!.post!.requestBody.content['application/json'].schema.$ref;
const normalized = '#/components/schemas/NormalizedInquiry';

const inheritedInquiry = inquirySchema(publicSettings, new Date('2026-11-20T12:00:00Z'));
test.each(['preferredTimeframe', 'childrenDetails'])(
  '%s uses the same optional text boundary before and after normalization',
  (field) => {
    const limit = 'x'.repeat(2000);
    for (const raw of ['', ' \t ', '  mid-March  ', ' ' + limit + ' ']) {
      expect(accepts(wire, { ...inquiry, [field]: raw })).toBe(true);
      expect(accepts(normalized, { ...inquiry, [field]: raw })).toBe(false);
    }
    expect(accepts(normalized, inquiry)).toBe(true);
    expect(accepts(normalized, { ...inquiry, [field]: limit })).toBe(true);
    const overlong = { ...inquiry, [field]: limit + 'x' };
    // Child details can be hidden. Only the service knows whether to retain them.
    expect(accepts(wire, overlong)).toBe(field === 'childrenDetails');
    expect(accepts(normalized, overlong)).toBe(false);
  },
);

test.each([
  { label: 'blank first name', fields: { firstName: '   ' }, valid: false },
  { label: 'padded email', fields: { email: ' client@example.invalid ' }, valid: true },
  { label: 'invalid padded email', fields: { email: ' no address ' }, valid: false },
  {
    label: 'domain label ending in a hyphen',
    fields: { email: 'hello@studio-.org' },
    valid: false,
  },
  {
    label: 'domain label beginning with a hyphen',
    fields: { email: 'hello@-studio.org' },
    valid: false,
  },
  {
    label: 'hyphen inside a domain label',
    fields: { email: ' hello@my-studio.org ' },
    valid: true,
  },
  { label: 'blank preferred day', fields: { preferredDay: '  ' }, valid: true },
  { label: 'nonblank invalid day', fields: { preferredDay: '2026-02-30' }, valid: false },
  { label: 'empty party size', fields: { numberOfPeople: '' }, valid: true },
  { label: 'blank session length', fields: { sessionLengthHours: ' ' }, valid: true },
  { label: 'numeric text party size', fields: { numberOfPeople: '2' }, valid: false },
  {
    label: 'padded maximum message',
    fields: { message: ' ' + 'a'.repeat(2000) + ' ' },
    valid: true,
  },
  { label: 'overlong message', fields: { message: 'a'.repeat(2001) }, valid: false },
  { label: 'padded special requests', fields: { specialRequests: '  Studio  ' }, valid: true },
  { label: 'blank optional text', fields: { message: '  ' }, valid: true },
  {
    label: 'padded surname at the limit',
    fields: { lastName: ' ' + 'a'.repeat(80) + ' ' },
    valid: true,
  },
  { label: 'empty postal code', fields: { postalCode: '' }, valid: true },
  { label: 'whitespace postal code', fields: { postalCode: ' \t ' }, valid: true },
  { label: 'padded postal code', fields: { postalCode: '  06001  ' }, valid: true },
  { label: 'short postal code', fields: { postalCode: ' 12 ' }, valid: false },
  { label: 'long postal code', fields: { postalCode: '1'.repeat(13) }, valid: false },
  {
    label: 'padded Unicode surname at the limit',
    fields: { lastName: ' ' + '𠮷'.repeat(80) + ' ' },
    valid: true,
  },
  {
    label: 'surname over the inherited limit',
    fields: { lastName: '𠮷'.repeat(81) },
    valid: false,
  },
])('inquiry normalization preserves the inherited rule for $label', ({ fields, valid }) => {
  const { sessionTypeId, ...contact } = { ...inquiry, ...fields };
  const result = inheritedInquiry.safeParse({ ...contact, shootType: 'family' });
  expect(result.success).toBe(valid);
  expect(accepts(wire, { ...contact, sessionTypeId })).toBe(valid);
  expect(accepts(normalized, { ...contact, sessionTypeId })).toBe(false);
  if (result.success) {
    const { shootType, ...clean } = result.data;
    expect(shootType).toBe('family');
    expect(accepts(normalized, { ...clean, sessionTypeId })).toBe(true);
  }
});

test('only the three fixed services must stay offered for both uses', () => {
  const category = {
    id: '0'.repeat(26),
    name: 'Studio portraits',
    sortOrder: 3,
    showInPortfolio: false,
    offerForInquiries: true,
    serviceKey: null,
  };
  const schema = '#/components/schemas/Category';
  for (const serviceKey of [null, 'maternity', 'newborn', 'family']) {
    for (const showInPortfolio of [false, true]) {
      for (const offerForInquiries of [false, true]) {
        const entry = { ...category, serviceKey, showInPortfolio, offerForInquiries };
        expect(accepts(schema, entry)).toBe(
          serviceKey === null || (showInPortfolio && offerForInquiries),
        );
      }
    }
  }
});

test('the public category list exposes offered choices and the owner can still edit withdrawn ones', () => {
  const admin = '#/paths/~1admin~1categories/get/responses/200/content/application~1json/schema';
  const published =
    '#/paths/~1public~1v1~1bootstrap/get/responses/200/content/application~1json/schema/properties/categories';
  const fixed = ['maternity', 'newborn', 'family'].map((serviceKey, sortOrder) => ({
    id: String(sortOrder).padStart(26, '0'),
    name: serviceKey,
    serviceKey,
    sortOrder,
    offerForInquiries: true,
    showInPortfolio: true,
  }));
  const custom = {
    ...fixed[0]!,
    id: '4'.repeat(26),
    name: 'Studio',
    serviceKey: null,
    sortOrder: 3,
  };
  for (const showInPortfolio of [false, true]) {
    for (const offerForInquiries of [false, true]) {
      const list = [...fixed, { ...custom, showInPortfolio, offerForInquiries }];
      expect(accepts(admin, list)).toBe(true);
      expect(accepts(published, list)).toBe(showInPortfolio || offerForInquiries);
      const ownerReader = shared.categoryListSchema;
      const publicReader = shared.publicCategoryListSchema;
      expect.soft(ownerReader.safeParse(list).success).toBe(true);
      expect.soft(publicReader.safeParse(list).success).toBe(showInPortfolio || offerForInquiries);
    }
  }
  for (const schema of [admin, published]) {
    expect(accepts(schema, [fixed[0], fixed[1], custom])).toBe(false);
    expect(accepts(schema, [...fixed, { ...custom, serviceKey: 'family' }])).toBe(false);
  }
});

test.each(['CategoryListInput', 'CategoryList', 'PublicCategoryList'])(
  '%s requires distinct IDs, positions and case-insensitive trimmed names',
  (schema) => {
    const ref = '#/components/schemas/' + schema;
    const rows = ['maternity', 'newborn', 'family'].map((name, sortOrder) => ({
      id: String(sortOrder).padStart(26, '0'),
      name,
      sortOrder,
      showInPortfolio: true,
      offerForInquiries: true,
      ...(schema === 'CategoryListInput' ? {} : { serviceKey: name }),
    }));
    expect(accepts(ref, rows)).toBe(true);
    for (const collision of [
      { id: rows[0]!.id },
      { sortOrder: 0 },
      { name: schema === 'CategoryListInput' ? ' MATERNITY ' : 'MATERNITY' },
    ]) {
      expect(accepts(ref, [rows[0], rows[1], { ...rows[2], ...collision }])).toBe(false);
    }
  },
);

test.each(['TestimonialListInput', 'TestimonialList'])(
  '%s rejects repeated IDs or positions even when the wording differs',
  (schema) => {
    const ref = '#/components/schemas/' + schema;
    const first = { id: '0'.repeat(26), quote: 'First quote', attribution: 'A', sortOrder: 0 };
    const second = { ...first, id: '1'.repeat(26), quote: 'Second quote', sortOrder: 1 };
    expect(accepts(ref, [first, second])).toBe(true);
    expect(accepts(ref, [first, { ...second, id: first.id }])).toBe(false);
    expect(accepts(ref, [first, { ...second, sortOrder: first.sortOrder }])).toBe(false);
  },
);

test.each(['SocialLinksInput', 'SocialLinks'])('%s requires distinct profile IDs', (schema) => {
  const ref = '#/components/schemas/' + schema;
  const first = { id: '0'.repeat(26), label: 'Photo feed', url: 'https://example.org/photos' };
  const second = { id: '1'.repeat(26), label: 'Studio', url: 'https://example.org/studio' };
  expect(accepts(ref, [first, second])).toBe(true);
  expect(accepts(ref, [first, { ...second, id: first.id }])).toBe(false);
});

test('owner verification addresses use the client email rule and return the trimmed address', () => {
  const override = '#/components/schemas/SessionDetailsInput/properties/recipientEmail';
  const confirmation = '#/components/schemas/SessionShareInput/oneOf/0/properties/confirmedAddress';
  const saved = '#/components/schemas/OwnerSessionShare/properties/verificationAddress';
  const client = { firstName: 'Studio', lastName: 'Client', sessionTypeId: inquiry.sessionTypeId };
  for (const email of [
    ' studio+family@example.invalid ',
    'studio+family@example.invalid',
    'studio@localhost',
    'a..b@example.invalid',
    'a'.repeat(245) + '@example.invalid',
    '',
  ]) {
    const result = clientInputSchema.safeParse({ ...client, email });
    for (const schema of [override, confirmation])
      expect(accepts(schema, email)).toBe(result.success);
    expect(accepts(saved, email)).toBe(result.success && email === email.trim());
  }
  expect(accepts(override, null)).toBe(true);
  expect(accepts(confirmation, null)).toBe(false);
});

test('the legacy client-editor refusal tells the owner how to recover the draft', async () => {
  const check = (code: string, message: string) =>
    assertContract(
      contract,
      '/admin/clients/{id}',
      'put',
      Response.json({ error: { code, message } }, { status: 400 }),
    );
  const instructions =
    'Your changes were not saved. Keep this tab open. Open the current client record in a new tab, review its details and copy only the edits you want to save.';
  await check('client_form_updated', instructions);
  await check('validation_failed', 'Check the highlighted fields.');
  await expect(check('client_form_updated', 'Invalid request.')).rejects.toThrow(
    /schema mismatch/i,
  );
});

test.each([
  { label: 'valid call', phone: '555-0100', token: 'x', valid: true },
  { label: 'letters in phone', phone: 'letters', token: 'x', valid: false },
  { label: 'empty challenge', phone: '555-0100', token: '', valid: false },
  { label: 'maximum challenge', phone: '555-0100', token: 'x'.repeat(2048), valid: true },
  { label: 'oversize challenge', phone: '555-0100', token: 'x'.repeat(2049), valid: false },
])('inherited inquiry and V1 contract agree on $label', ({ phone, token, valid }) => {
  const { sessionTypeId, ...contact } = inquiry;
  const fields = { ...contact, contactMethod: 'call', phone, turnstileToken: token };
  expect(inheritedInquiry.safeParse({ ...fields, shootType: 'family' }).success).toBe(valid);
  expect(accepts(wire, { ...fields, sessionTypeId })).toBe(valid);
  expect(accepts(normalized, { ...fields, sessionTypeId })).toBe(valid);
});

test.each([
  { method: 'call', raw: '  +1 (202) 555-0100  ', saved: '+1 (202) 555-0100', valid: true },
  { method: 'email', raw: '   ', saved: undefined, valid: true },
  { method: 'text', raw: '   ', saved: undefined, valid: false },
  { method: 'call', raw: '  123456  ', saved: '123456', valid: false },
  { method: 'call', raw: '  ' + '1'.repeat(20) + '  ', saved: '1'.repeat(20), valid: true },
  { method: 'call', raw: '1'.repeat(21), saved: '1'.repeat(21), valid: false },
])('inquiry phone normalization for $method with "$raw"', ({ method, raw, saved, valid }) => {
  const { sessionTypeId, ...contact } = inquiry;
  const fields = { ...contact, contactMethod: method };
  const result = inheritedInquiry.safeParse({ ...fields, shootType: 'family', phone: raw });
  expect(result.success).toBe(valid);
  expect(accepts(wire, { ...fields, sessionTypeId, phone: raw })).toBe(valid);
  if (result.success) {
    expect(result.data.phone).toBe(saved);
    const projection = {
      ...fields,
      sessionTypeId,
      ...(saved === undefined ? {} : { phone: saved }),
    };
    expect(accepts(normalized, projection)).toBe(true);
    expect(accepts(normalized, { ...fields, sessionTypeId, phone: raw })).toBe(raw === saved);
  }
});

test.each([
  [
    'SessionShareInput',
    {
      shared: true,
      addressConfirmed: true,
      confirmedAddress: inquiry.email,
      reviewedOtherClientCount: 0,
    },
  ],
  ['SessionShareInput', { shared: false }],
  ['SessionDetailsInput', { message: 'Meet at the studio.', recipientEmail: null }],
] as const)('%s binds the owner action to the reviewed revision', (schema, action) => {
  const reference = '#/components/schemas/' + schema;
  expect(accepts(reference, action)).toBe(false);
  expect(accepts(reference, { ...action, expectedRevision: '' })).toBe(false);
  expect(accepts(reference, { ...action, expectedRevision: 'a'.repeat(32) })).toBe(true);
});

test('enabling sharing requires the duplicate-address count the owner reviewed', () => {
  const schema = '#/components/schemas/SessionShareInput';
  const enable = {
    shared: true,
    addressConfirmed: true,
    confirmedAddress: inquiry.email,
    expectedRevision: 'a'.repeat(32),
  };
  expect(accepts(schema, enable)).toBe(false);
  for (const count of [0, 2]) {
    expect(accepts(schema, { ...enable, reviewedOtherClientCount: count })).toBe(true);
  }
  for (const count of [-1, 0.5, '0']) {
    expect(accepts(schema, { ...enable, reviewedOtherClientCount: count })).toBe(false);
  }
  const revoke = { shared: false, expectedRevision: enable.expectedRevision };
  expect(accepts(schema, revoke)).toBe(true);
  expect(accepts(schema, { ...revoke, reviewedOtherClientCount: 0 })).toBe(false);
});

test('owner reads supply a revision even when sharing is private', () => {
  const share = {
    message: '',
    verificationAddress: inquiry.email,
    usesSeparateAddress: false,
    otherClientCount: 0,
    sharingEnabled: true,
    linkState: 'private',
    shareUrl: null,
  };
  const reference = '#/components/schemas/OwnerSessionShare';
  expect(accepts(reference, share)).toBe(false);
  expect(accepts(reference, { ...share, sharingRevision: 'b'.repeat(32) })).toBe(true);
});

test('a copyable session link opens the private session route', () => {
  const read = '#/components/schemas/OwnerSessionShare';
  const share = {
    message: '',
    verificationAddress: inquiry.email,
    usesSeparateAddress: false,
    otherClientCount: 0,
    sharingEnabled: true,
    linkState: 'shared',
    sharingRevision: 'b'.repeat(32),
  };
  const origin = 'https://studio.example.invalid';
  const path = '/s/' + 'a'.repeat(64);
  expect(accepts(read, { ...share, shareUrl: origin + path })).toBe(true);
  expect(accepts(read, { ...share, shareUrl: 'http://127.0.0.1:4173' + path })).toBe(true);
  for (const shareUrl of [
    'mailto:studio@example.invalid',
    origin + '/contact',
    origin + '/s/short',
    origin + path + '?copy=1',
    origin + path + '#summary',
    'https://user@studio.example.invalid' + path,
    'https://:443' + path,
    origin + ':65536' + path,
  ]) {
    expect(accepts(read, { ...share, shareUrl })).toBe(false);
  }
});

test('owner client responses expose only the documented record and redacted mail fields', () => {
  const list = '#/paths/~1admin~1clients/get/responses/200/content/application~1json/schema';
  const detail =
    '#/paths/~1admin~1clients~1%7Bid%7D/get/responses/200/content/application~1json/schema';
  const client = {
    id: '1'.repeat(26),
    firstName: 'Studio',
    lastName: 'Tester',
    email: inquiry.email,
    phone: null,
    notes: '',
    sessionDate: null,
    sessionTypeId: inquiry.sessionTypeId,
    sessionTypeName: 'Family',
    createdAt: '2026-11-18T12:00:00Z',
  };
  const entry = {
    id: '2'.repeat(26),
    templateId: null,
    questionnaireInviteId: null,
    subject: 'Session verification',
    body: '[access code omitted]',
    sentAt: client.createdAt,
  };
  const record = {
    ...client,
    sharingRevision: 'b'.repeat(32),
    emails: [entry],
    questionnaires: [],
    checklist: [],
  };
  expect(accepts(list, [client])).toBe(true);
  expect(accepts(detail, record)).toBe(true);
  expect(accepts(list, [{ ...client, rememberedBrowserCount: 2 }])).toBe(false);
  expect(accepts(detail, { ...record, lastVerifiedAt: client.createdAt })).toBe(false);
  for (const extra of [{ providerMessageId: 'fixture-receipt' }, { codeUsed: true }]) {
    expect(accepts(detail, { ...record, emails: [{ ...entry, ...extra }] })).toBe(false);
  }
});

test.each(['session-share', 'session-details'])('%s declares the stale owner response', (route) => {
  const schema = `#/paths/~1admin~1clients~1%7Bid%7D~1${route}/put/responses/409/content/application~1json/schema`;
  const error = { code: 'session_share_changed', message: 'Review the current sharing status.' };
  expect(accepts(schema, { error })).toBe(true);
  expect(accepts(schema, { error: { ...error, shareUrl: 'unexpected' } })).toBe(false);
});

test.each([
  ['international phone', { phone: '  +1 (555) 010-1234  ' }, true],
  ['seven characters', { phone: '1234567' }, true],
  ['twenty characters', { phone: '1'.repeat(20) }, true],
  ['blank phone', { phone: '' }, true],
  ['null phone', { phone: null }, true],
  ['short phone', { phone: 'abc' }, false],
  ['six digits', { phone: '123456' }, false],
  ['twenty-one digits', { phone: '1'.repeat(21) }, false],
  ['letters in phone', { phone: '123abcd' }, false],
  ['whitespace-only phone', { phone: '   ' }, false],
  ['unexpected property', { unexpected: true }, false],
  ['blank first name', { firstName: '  ' }, false],
  ['embedded newline', { lastName: 'Test\nName' }, false],
  ['padded name at the limit', { firstName: ' ' + 'a'.repeat(80) + ' ' }, true],
  ['overlong name', { lastName: 'a'.repeat(81) }, false],
  ['padded email', { email: ' tester@example.invalid ' }, true],
  ['malformed email', { email: 'a..b@example.invalid' }, false],
  ['overlong email', { email: 'a'.repeat(240) + '@example.invalid' }, false],
  ['empty date', { sessionDate: '' }, true],
  ['impossible date', { sessionDate: '2026-02-30' }, false],
  ['padded notes at the limit', { notes: ' ' + 'a'.repeat(4000) + ' ' }, true],
] as const)('client create and update retain the shared rule for %s', (_, fields, expected) => {
  const contact = {
    firstName: 'Studio',
    lastName: 'Tester',
    email: 'tester@example.invalid',
    ...fields,
  };
  expect(
    shared.legacyClientInputSchema.safeParse({ ...contact, shootType: 'family' }).success,
  ).toBe(expected);
  const input = { ...contact, sessionTypeId: '0'.repeat(26) };
  const create = '#/components/schemas/ClientInput';
  const update = '#/components/schemas/ClientUpdateInput';
  expect(accepts(create, input)).toBe(expected);
  expect(accepts(update, { ...input, expectedRevision: 'a'.repeat(32) })).toBe(expected);
  expect.soft(clientInputSchema.safeParse(input).success).toBe(expected);
  expect
    .soft(clientUpdateReader.safeParse({ ...input, expectedRevision: 'a'.repeat(32) }).success)
    .toBe(expected);
});

test('ordinary client edits carry the revision read with the draft', () => {
  const route = contract.paths['/admin/clients/{id}']!;
  const update = route.put!.requestBody.content['application/json'].schema.$ref;
  const create =
    contract.paths['/admin/clients']!.post!.requestBody.content['application/json'].schema.$ref;
  const input = {
    firstName: 'Test',
    lastName: 'Client',
    email: inquiry.email,
    sessionTypeId: inquiry.sessionTypeId,
  };
  const revision = 'a'.repeat(32);
  expect(accepts(create, input)).toBe(true);
  expect(accepts(create, { ...input, expectedRevision: revision })).toBe(false);
  expect(accepts(update, input)).toBe(false);
  expect(accepts(update, { ...input, expectedRevision: '' })).toBe(false);
  expect(accepts(update, { ...input, expectedRevision: revision })).toBe(true);
  expect.soft(clientInputSchema.safeParse(input).success).toBe(true);
  expect(clientInputSchema.safeParse({ ...input, expectedRevision: revision }).success).toBe(false);
  expect(clientUpdateReader.safeParse(input).success).toBe(false);
  expect
    .soft(clientUpdateReader.safeParse({ ...input, expectedRevision: revision }).success)
    .toBe(true);
  const detail = {
    ...input,
    id: 'test',
    phone: null,
    sessionDate: null,
    notes: '',
    createdAt: '2026-11-18T12:00:00Z',
    sessionTypeName: 'Family',
    emails: [],
    checklist: [],
    questionnaires: [],
  };
  const read =
    '#/paths/~1admin~1clients~1%7Bid%7D/get/responses/200/content/application~1json/schema';
  expect(accepts(read, detail)).toBe(false);
  expect(accepts(read, { ...detail, sharingRevision: revision })).toBe(true);
  const conflict =
    '#/paths/~1admin~1clients~1%7Bid%7D/put/responses/409/content/application~1json/schema';
  expect(
    accepts(conflict, { error: { code: 'session_share_changed', message: 'Review this client.' } }),
  ).toBe(true);
});

test('share and details saves each return their documented owner response', () => {
  const owner = {
    message: '',
    verificationAddress: inquiry.email,
    usesSeparateAddress: false,
    otherClientCount: 0,
    sharingEnabled: true,
    linkState: 'private',
    shareUrl: null,
    sharingRevision: 'a'.repeat(32),
  };
  const response = (route: string) =>
    '#/paths/~1admin~1clients~1%7Bid%7D~1' +
    route +
    '/put/responses/200/content/application~1json/schema';
  expect(accepts(response('session-share'), owner)).toBe(true);
  expect(accepts(response('session-share'), { share: owner, linkClosed: true })).toBe(false);
  expect(accepts(response('session-details'), owner)).toBe(false);
  for (const linkClosed of [true, false]) {
    expect(accepts(response('session-details'), { share: owner, linkClosed })).toBe(true);
  }
});

test.each([{ dueDate: 'invalid-date' }, { childrenDetails: 'a'.repeat(2001) }])(
  'conditional fields can reach applicability checks and must be valid if retained',
  (conditional) => {
    const input = { ...inquiry, ...conditional };
    expect(accepts(wire, input)).toBe(true);
    expect(accepts(normalized, input)).toBe(false);
    expect(accepts(normalized, inquiry)).toBe(true);
  },
);

test('category input counts trimmed characters and published names are canonical', () => {
  const input = '#/components/schemas/CategoryInput';
  const label = 'a'.repeat(40);
  const category = {
    id: '0'.repeat(26),
    name: ` ${label} `,
    sortOrder: 3,
    showInPortfolio: true,
    offerForInquiries: true,
  };
  expect(accepts(input, category)).toBe(true);
  for (const name of ['   ', ' GENERAL ', 'a'.repeat(41)]) {
    expect(accepts(input, { ...category, name })).toBe(false);
  }
  const published = { ...category, serviceKey: null };
  expect(accepts('#/components/schemas/Category', published)).toBe(false);
  expect(accepts('#/components/schemas/Category', { ...published, name: label })).toBe(true);
});

test.each([
  'categories',
  'testimonials',
  'home',
  'page-descriptions',
  'social-links',
  'pricing',
  'faq',
  'pages/{page}',
])('the %s editor declares stale and missing version handling', (section) => {
  const write = contract.paths[`/admin/${section}`]!.put!;
  expect(write.parameters).toContainEqual({ $ref: '#/components/parameters/EditorIfMatch' });
  expect(write.responses['412']?.$ref).toBe('#/components/responses/StaleEditor');
  expect(write.responses['428']?.$ref).toBe('#/components/responses/EditorPreconditionRequired');
});

test.each(['categories', 'testimonials', 'pricing', 'faq', 'pages/{page}'])(
  'the %s owner read supplies its section tag',
  (route) => {
    const response = contract.paths['/admin/' + route]!.get?.responses['200'];
    expect(response).toMatchObject({ headers: { ETag: { required: true } } });
    const path = encodeURIComponent(('/admin/' + route).replaceAll('/', '~1'));
    const schema = '#/paths/' + path + '/get/responses/200/headers/ETag/schema';
    const tag = '"' + 'a'.repeat(32) + '"';
    expect(accepts(schema, tag)).toBe(true);
    expect(accepts(schema, 'W/' + tag)).toBe(false);
  },
);

test('the combined site read binds a strong tag to each of its three drafts', () => {
  const reference = '#/components/schemas/SiteContent/properties/editTags';
  const tags = {
    home: '"' + '1'.repeat(32) + '"',
    pageDescriptions: '"' + '2'.repeat(32) + '"',
    socialLinks: '"' + '3'.repeat(32) + '"',
  };
  expect(accepts(reference, tags)).toBe(true);
  for (const [field, valid] of Object.entries(tags)) {
    expect(
      accepts(reference, Object.fromEntries(Object.entries(tags).filter(([k]) => k !== field))),
    ).toBe(false);
    for (const invalid of ['', '*', valid.slice(1, -1), 'W/' + valid, valid + ', ' + tags.home])
      expect(accepts(reference, { ...tags, [field]: invalid })).toBe(false);
  }
});

test('the contract validates the strong ETag on an owner FAQ response', async () => {
  const check = (tag?: string) =>
    assertContract(
      contract,
      '/admin/faq',
      'get',
      Response.json([], { headers: tag ? { ETag: tag } : {} }),
    );
  const tag = '"' + 'a'.repeat(32) + '"';
  await check(tag);
  await expect(check()).rejects.toThrow(/Missing contract header: ETag/);
  await expect(check('W/' + tag)).rejects.toThrow(/Invalid contract header: ETag/);
});

test('saving Home requires a nonblank introduction within the 1,200-character limit', () => {
  const request = '#/paths/~1admin~1home/put/requestBody/content/application~1json/schema';
  const acceptsIntro = (homeIntroMd: string) =>
    accepts(request, { heroImageId: null, serviceArea: 'Connecticut', homeIntroMd });

  for (const valid of ['A', 'First paragraph.\n\n**Second paragraph.**', 'a'.repeat(1200)]) {
    expect(acceptsIntro(valid)).toBe(true);
  }
  for (const invalid of ['', ' \t\n\u00a0', 'a'.repeat(1201)]) {
    expect(acceptsIntro(invalid)).toBe(false);
  }
});
