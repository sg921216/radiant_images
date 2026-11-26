import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {
  bootstrapSchema,
  publishedSocialProfileSchema,
  socialProfileUrl,
  type GalleryImage,
} from '@radiant/shared';
export type ContractDocument = {
  info?: { version: string };
  paths: Record<string, Record<string, unknown>>;
  components: Record<string, unknown>;
};
type Parameter = { $ref?: string; in?: string; name?: string; required?: boolean; schema?: object };
type Operation = {
  security?: unknown[];
  responses: Record<string, Reply>;
  requestBody?: Reply;
  parameters?: Parameter[];
};
type Reply = {
  $ref?: string;
  content?: Record<string, { schema: object }>;
  headers?: Record<string, { required?: boolean; schema: { type?: string } }>;
};
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);
export function checkProtectedDeclarations(document: ContractDocument): void {
  for (const [path, item] of Object.entries(document.paths))
    for (const [method, value] of Object.entries(item)) {
      if (!methods.has(method)) continue;
      const operation = value as Operation;
      if (
        operation.security?.length &&
        (!operation.responses['401'] || !operation.responses['403'])
      )
        throw new Error(`Missing authorization responses: ${method} ${path}`);
    }
}
export function checkApplicableDeclarations(document: ContractDocument): void {
  checkProtectedDeclarations(document);
  for (const [path, item] of Object.entries(document.paths))
    for (const [method, value] of Object.entries(item)) {
      if (!methods.has(method)) continue;
      const operation = value as Operation;
      const required = new Set(['500', '503']);
      const mutation = !['get', 'head', 'options'].includes(method);
      const clientSession = method === 'post' && path.startsWith('/client-session/');
      if (document.info?.version === '0.3.0' && method === 'put') {
        if (
          [
            'pricing',
            'faq',
            'categories',
            'testimonials',
            'home',
            'page-descriptions',
            'social-links',
            'pages/{page}',
          ].some((section) => path === '/admin/' + section)
        ) {
          required.add('412');
          required.add('428');
        }
        if (
          [
            '/admin/clients/{id}',
            '/admin/clients/{id}/session-share',
            '/admin/clients/{id}/session-details',
          ].includes(path)
        )
          required.add('409');
      }
      if (mutation) required.add('413');
      if (
        (mutation && path !== '/auth/logout') ||
        path.includes('{') ||
        path === '/admin/clients' ||
        path === '/auth/google/callback'
      )
        required.add('400');
      if (
        (path.startsWith('/admin/') && mutation) ||
        path.startsWith('/auth/google/') ||
        path === '/auth/exchange' ||
        (clientSession && path !== '/client-session/forget') ||
        (mutation && (path === '/inquiries' || path.startsWith('/questionnaire/')))
      )
        required.add('429');
      if (
        (path.includes('{id}') && path !== '/admin/gallery/order') ||
        path.startsWith('/questionnaire/') ||
        clientSession
      )
        required.add('404');
      if (
        path === '/inquiries' ||
        (path === '/admin/gallery' && method === 'post') ||
        (path.startsWith('/questionnaire/') && mutation)
      )
        required.add('409');
      if (path === '/auth/exchange') required.add('403');
      if (path === '/auth/google/callback' || (path === '/admin/config' && method === 'put'))
        required.add('502');
      if (
        path === '/inquiries' ||
        path === '/client-session/request-code' ||
        path.endsWith('/emails') ||
        path.endsWith('/questionnaires')
      ) {
        required.add('502');
        required.add('504');
      }
      for (const status of required)
        if (!operation.responses[status])
          throw new Error(`Missing applicable response: ${method} ${path} ${status}`);
    }
}
function resolve(document: ContractDocument, value: Reply): Reply {
  if (!value.$ref) return value;
  if (!value.$ref.startsWith('#/')) throw new Error('External contract references are forbidden');
  let result: unknown = document;
  for (const part of value.$ref.slice(2).split('/'))
    result = (result as Record<string, unknown>)[part.replaceAll('~1', '/').replaceAll('~0', '~')];
  if (!result) throw new Error('Unresolved contract reference');
  return result as Reply;
}
function schemaWithDefinitions(document: ContractDocument, schema: object): object {
  if (!JSON.stringify(schema).includes('#/components/schemas/')) return schema;
  return JSON.parse(
    JSON.stringify({ ...schema, $defs: document.components.schemas }).replaceAll(
      '#/components/schemas/',
      '#/$defs/',
    ),
  ) as object;
}
export function createContractValidator() {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addFormat('serialized-web-url', (value: string) => {
    const url = URL.parse(value);
    return url !== null && ['https:', 'http:'].includes(url.protocol) && url.href === value;
  });
  ajv.addFormat('https-profile-url', (value: string) => socialProfileUrl.safeParse(value).success);
  ajv.addFormat(
    'serialized-https-profile-url',
    (value: string) => publishedSocialProfileSchema.shape.url.safeParse(value).success,
  );
  // JSON Schema's uniqueItems compares whole objects, including non-key fields.
  ajv.addKeyword({
    keyword: 'x-uniqueBy',
    type: 'array',
    schemaType: 'array',
    metaSchema: { type: 'array', items: { type: 'string' }, minItems: 1, uniqueItems: true },
    validate(fields: string[], rows: Record<string, unknown>[]) {
      const keys = rows.map((row) => JSON.stringify(fields.map((field) => row?.[field])));
      return new Set(keys).size === rows.length;
    },
  });
  ajv.addKeyword({
    keyword: 'x-uniqueTrimmedTextBy',
    type: 'array',
    schemaType: 'string',
    validate(field: string, rows: Record<string, unknown>[]) {
      const keys = new Set<string>();
      for (const row of rows) {
        const value = row?.[field];
        if (typeof value !== 'string') continue; // The item schema checks the field type.
        const key = value.trim().toLowerCase();
        if (keys.has(key)) return false;
        keys.add(key);
      }
      return true;
    },
  });
  return ajv;
}
// Compile once per declaration and document. The performance profile checks every sample.
const validators = new WeakMap<
  ContractDocument,
  {
    ajv: ReturnType<typeof createContractValidator>;
    schemas: WeakMap<object, (value: unknown) => boolean>;
  }
>();
function validValue(document: ContractDocument, schema: object, value: unknown) {
  let cache = validators.get(document);
  if (!cache) {
    cache = { ajv: createContractValidator(), schemas: new WeakMap() };
    validators.set(document, cache);
  }
  let check = cache.schemas.get(schema);
  if (!check) {
    check = cache.ajv.compile(schemaWithDefinitions(document, schema));
    cache.schemas.set(schema, check);
  }
  return check(value);
}
export async function assertContract(
  document: ContractDocument,
  path: string,
  method: string,
  response: Response,
  request?: Request,
): Promise<void> {
  const operation = document.paths[path]?.[method.toLowerCase()] as Operation | undefined;
  const declaration = operation?.responses[String(response.status)];
  if (!declaration)
    throw new Error(`Undeclared contract response: ${method} ${path} ${response.status}`);
  const reply = resolve(document, declaration);
  const validate = (schema: object, value: unknown) => validValue(document, schema, value);
  if (response.ok && request && operation) {
    for (const entry of operation.parameters ?? []) {
      const parameter = resolve(document, entry) as Parameter;
      if (parameter.in !== 'header' || !parameter.name) continue;
      const raw = request.headers.get(parameter.name);
      if (
        (parameter.required && raw === null) ||
        (raw !== null && parameter.schema && !validate(parameter.schema, raw))
      )
        throw new Error('Invalid contract request header: ' + parameter.name);
    }
    const bodySchema =
      operation.requestBody &&
      resolve(document, operation.requestBody).content?.['application/json']?.schema;
    if (bodySchema) {
      if (
        request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
          'application/json' ||
        !validate(bodySchema, await request.json().catch(() => undefined))
      )
        throw new Error('Invalid contract request: ' + method + ' ' + path);
    }
  }
  for (const [name, header] of Object.entries(reply.headers ?? {})) {
    const raw = response.headers.get(name);
    if (header.required && raw === null) throw new Error(`Missing contract header: ${name}`);
    if (raw !== null) {
      const value = header.schema.type === 'integer' && /^\d+$/.test(raw) ? Number(raw) : raw;
      if (!validate(header.schema, value)) throw new Error(`Invalid contract header: ${name}`);
    }
  }
  const schema = reply.content?.['application/json']?.schema;
  if (schema) {
    const mediaType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    if (mediaType !== 'application/json') throw new Error('Expected JSON contract response');
    const value: unknown = await response
      .clone()
      .json()
      .catch(() => undefined);
    if (!validate(schema, value))
      throw new Error(`Contract schema mismatch: ${method} ${path} ${response.status}`);
    if (
      (path === '/public/bootstrap' || path === '/public/001/bootstrap') &&
      response.status === 200 &&
      !bootstrapSchema.safeParse(value).success
    )
      throw new Error('The shipped browser rejected the legacy bootstrap response');
    if (
      response.status === 200 &&
      ['/public/bootstrap', '/public/001/bootstrap', '/public/v1/bootstrap'].includes(path)
    ) {
      // The wire schema checks the URL fields. Their paths also depend on the enclosing photo ID.
      const { gallery } = value as { gallery: Pick<GalleryImage, 'id' | 'urls'>[] };
      for (const photo of gallery) {
        for (const [variant, href] of Object.entries(photo.urls)) {
          const url = URL.parse(href);
          if (
            !url ||
            !['http:', 'https:'].includes(url.protocol) ||
            url.pathname !== `/images/${photo.id}/${variant}`
          )
            throw new Error(`Incorrect gallery derivative URL for ${variant}`);
        }
      }
    }
  }
}
