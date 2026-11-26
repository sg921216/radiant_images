import { ulid } from 'ulid';
import { categoryListInputSchema, type Category } from '@radiant/shared';
import { AdminLayout } from '../../components/AdminLayout';
import {
  PublicationEditor,
  useOwnerRead,
  ordered,
  moveEarlier,
} from '../../components/PublicationEditor';
import { editorRequest } from '../../lib/api';
const path = '/admin/categories',
  read = () => editorRequest<Category[]>(path);
export default function Categories() {
  return (
    <AdminLayout>
      <CategoriesEditor />
    </AdminLayout>
  );
}
export function CategoriesEditor() {
  const { value, refresh, error } = useOwnerRead(read);
  return (
    <>
      <h1>Categories</h1>
      <p>
        Renaming a studio service updates its category label in Portfolio, inquiries, session
        summaries and new emails. The navigation label, page heading, address and pricing stay the
        same.
      </p>
      {error && <p role="alert">{error}</p>}
      {value && (
        <PublicationEditor
          title="Portfolio and inquiry categories"
          path={path}
          saveLabel="Save categories"
          publication={value}
          refresh={refresh}
          prepare={(rows) =>
            categoryListInputSchema.safeParse(rows.map(({ serviceKey: _key, ...row }) => row))
          }
          preview={(rows) => (
            <ol>
              {rows.map((r) => (
                <li key={r.id}>
                  {r.name} · Portfolio {r.showInPortfolio ? 'on' : 'off'} · Inquiries{' '}
                  {r.offerForInquiries ? 'on' : 'off'}
                </li>
              ))}
            </ol>
          )}
        >
          {({ value: rows, original, change, field }) => {
            const update = (index: number, edit: Partial<Category>) =>
              change(rows.map((r, i) => (index === i ? { ...r, ...edit } : r)));
            return (
              <>
                {rows.map((row, i) => (
                  <fieldset key={row.id}>
                    <legend>Category {i + 1}</legend>
                    <label>
                      Category name
                      <input
                        {...field(i + '.name')}
                        value={row.name}
                        onChange={(e) => update(i, { name: e.target.value })}
                      />
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        disabled={Boolean(row.serviceKey)}
                        checked={row.showInPortfolio}
                        onChange={(e) => update(i, { showInPortfolio: e.target.checked })}
                      />
                      Show in Portfolio
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        disabled={Boolean(row.serviceKey)}
                        checked={row.offerForInquiries}
                        onChange={(e) => update(i, { offerForInquiries: e.target.checked })}
                      />
                      Offer for inquiries
                    </label>
                    <button
                      className="secondary"
                      disabled={!i}
                      onClick={() => change(ordered(moveEarlier(rows, i)))}
                    >
                      Move category {i + 1} up
                    </button>
                    <button
                      className="secondary"
                      disabled={Boolean(row.serviceKey)}
                      onClick={() => change(ordered(rows.filter((r) => r.id !== row.id)))}
                    >
                      Remove category {i + 1}
                    </button>
                  </fieldset>
                ))}
                {original
                  .filter((row) => !rows.some((r) => r.id === row.id))
                  .map((row) => (
                    <button
                      className="secondary"
                      key={row.id}
                      onClick={() => {
                        const index = original.findIndex((r) => r.id === row.id);
                        change(ordered([...rows.slice(0, index), row, ...rows.slice(index)]));
                      }}
                    >
                      Restore removed category {row.name}
                    </button>
                  ))}
                <button
                  className="secondary"
                  disabled={rows.length >= 20}
                  onClick={() =>
                    change(
                      ordered([
                        ...rows,
                        {
                          id: ulid(),
                          name: '',
                          sortOrder: 0,
                          serviceKey: null,
                          offerForInquiries: true,
                          showInPortfolio: true,
                        },
                      ]),
                    )
                  }
                >
                  Add category
                </button>
              </>
            );
          }}
        </PublicationEditor>
      )}
    </>
  );
}
