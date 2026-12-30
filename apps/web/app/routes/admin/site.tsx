import { ulid } from 'ulid';
import { useState } from 'react';
import {
  homeInputSchema,
  pageDescriptionsInputSchema,
  socialLinksInputSchema,
  siteContentSchema,
  marketingPageSchema,
  defaultDescriptions,
  type SiteContent,
  type V1GalleryImage,
} from '@radiant/shared';
import { AdminLayout } from '../../components/AdminLayout';
import { PublicationEditor, useOwnerRead, moveEarlier } from '../../components/PublicationEditor';
import { apiRequest } from '../../lib/api';

const read = async () =>
  siteContentSchema.parse(await apiRequest('/admin/site-content', { auth: true }));
const readGallery = () => apiRequest<V1GalleryImage[]>('/admin/gallery', { auth: true });
type Section = keyof SiteContent['editTags'];
function publication<K extends Section>(site: SiteContent, key: K) {
  return { value: site[key], etag: site.editTags[key] };
}

function HeroPreview({ photo }: { photo: V1GalleryImage | null | undefined }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="hero-preview" aria-label="Hero preview">
      <figcaption>Hero preview</figcaption>
      {failed || photo === undefined ? (
        <p role="status">Preview unavailable.</p>
      ) : (
        <img
          src={photo ? photo.urls.card : '/stationery-480.webp'}
          alt={photo?.altText ?? ''}
          onError={() => setFailed(true)}
        />
      )}
    </figure>
  );
}

export function SiteEditor() {
  const { value: site, error, refresh } = useOwnerRead(read);
  const { value: photos, error: galleryError } = useOwnerRead(readGallery);
  function section<K extends Section>(key: K) {
    return {
      publication: publication(site!, key),
      refresh: async () => publication(await refresh(), key),
    };
  }
  return (
    <>
      <h1>Site content</h1>
      {error && <p role="alert">{error}</p>}
      {site && (
        <>
          <PublicationEditor
            title="Home"
            path="/admin/home"
            saveLabel="Save Home"
            {...section('home')}
            prepare={(home) => homeInputSchema.safeParse(home)}
            preview={(home) => (
              <>
                <p>{home.homeIntroMd}</p>
                <p>{home.serviceArea}</p>
                <p>
                  {home.heroImageId
                    ? (photos?.find((p) => p.id === home.heroImageId)?.altText ??
                      'Published photograph')
                    : 'Decorative artwork'}
                </p>
              </>
            )}
          >
            {({ value, change, field }) => (
              <div className="home-editor">
                {galleryError && <p role="alert">{galleryError}</p>}
                <label>
                  Hero photograph
                  <select
                    {...field('heroImageId')}
                    disabled={!photos}
                    value={value.heroImageId ?? ''}
                    onChange={(e) => change({ ...value, heroImageId: e.target.value || null })}
                  >
                    <option value="">Decorative artwork</option>
                    {photos?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.altText}
                      </option>
                    ))}
                  </select>
                </label>
                {photos && (
                  <HeroPreview
                    key={value.heroImageId ?? 'artwork'}
                    photo={
                      value.heroImageId ? photos.find((p) => p.id === value.heroImageId) : null
                    }
                  />
                )}
                <label>
                  Home introduction
                  <textarea
                    {...field('homeIntroMd')}
                    value={value.homeIntroMd}
                    onChange={(e) => change({ ...value, homeIntroMd: e.target.value })}
                  />
                </label>
                <label>
                  Service area
                  <input
                    {...field('serviceArea')}
                    value={value.serviceArea}
                    onChange={(e) => change({ ...value, serviceArea: e.target.value })}
                  />
                </label>
              </div>
            )}
          </PublicationEditor>
          <PublicationEditor
            title="Page descriptions"
            path="/admin/page-descriptions"
            saveLabel="Save descriptions"
            {...section('pageDescriptions')}
            prepare={(v) => pageDescriptionsInputSchema.safeParse(v)}
            preview={(v) => (
              <dl>
                {marketingPageSchema.options.map((key) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{v[key] || defaultDescriptions[key]}</dd>
                  </div>
                ))}
              </dl>
            )}
          >
            {({ value, change, field }) => (
              <>
                <p>
                  Use 50–160 characters. Clear a description to use the studio default shown in its
                  field.
                </p>
                {marketingPageSchema.options.map((key) => (
                  <label key={key}>
                    {key[0]!.toUpperCase() + key.slice(1)} description
                    <textarea
                      {...field(key)}
                      value={value[key]}
                      placeholder={defaultDescriptions[key]}
                      onChange={(e) => change({ ...value, [key]: e.target.value })}
                    />
                  </label>
                ))}
              </>
            )}
          </PublicationEditor>
          <PublicationEditor
            title="Social links"
            path="/admin/social-links"
            saveLabel="Save social links"
            {...section('socialLinks')}
            prepare={(v) => socialLinksInputSchema.safeParse(v)}
            preview={(rows) =>
              rows.length ? (
                <ol>
                  {rows.map((r) => (
                    <li key={r.id}>
                      {r.label} <span>{r.url}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>No social profiles are published.</p>
              )
            }
          >
            {({ value: rows, change, field }) => (
              <>
                {rows.map((r, i) => (
                  <fieldset key={r.id}>
                    <legend>Profile {i + 1}</legend>
                    <label>
                      Profile label
                      <input
                        {...field(i + '.label')}
                        value={r.label}
                        onChange={(e) =>
                          change(
                            rows.map((p) => (p.id === r.id ? { ...r, label: e.target.value } : p)),
                          )
                        }
                      />
                    </label>
                    <label>
                      Profile address
                      <input
                        {...field(i + '.url')}
                        type="url"
                        value={r.url}
                        onChange={(e) =>
                          change(
                            rows.map((p) => (p.id === r.id ? { ...r, url: e.target.value } : p)),
                          )
                        }
                      />
                    </label>
                    <button
                      className="secondary"
                      disabled={!i}
                      onClick={() => change(moveEarlier(rows, i))}
                    >
                      Move profile {i + 1} up
                    </button>
                    <button
                      className="secondary"
                      onClick={() => change(rows.filter((p) => p.id !== r.id))}
                    >
                      Remove profile {i + 1}
                    </button>
                  </fieldset>
                ))}
                <button
                  className="secondary"
                  disabled={rows.length >= 8}
                  onClick={() => change([...rows, { id: ulid(), label: '', url: '' }])}
                >
                  Add profile
                </button>
              </>
            )}
          </PublicationEditor>
        </>
      )}
    </>
  );
}
export default function Site() {
  return (
    <AdminLayout>
      <SiteEditor />
    </AdminLayout>
  );
}
