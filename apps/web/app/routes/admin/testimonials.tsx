import { ulid } from 'ulid';
import { testimonialListInputSchema, type TestimonialInput } from '@radiant/shared';
import { AdminLayout } from '../../components/AdminLayout';
import {
  PublicationEditor,
  useOwnerRead,
  ordered,
  moveEarlier,
} from '../../components/PublicationEditor';
import { editorRequest } from '../../lib/api';
const path = '/admin/testimonials';
const read = () => editorRequest<TestimonialInput[]>(path);
export function TestimonialsEditor() {
  const { value, refresh, error } = useOwnerRead(read);
  return (
    <>
      <h1>Testimonials</h1>
      {error && <p role="alert">{error}</p>}
      {value && (
        <PublicationEditor
          title="Home testimonials"
          path={path}
          saveLabel="Save testimonials"
          publication={value}
          refresh={refresh}
          prepare={(rows) => testimonialListInputSchema.safeParse(rows)}
          preview={(rows) =>
            rows.length ? (
              rows.map((row) => (
                <blockquote key={row.id}>
                  {row.quote}
                  <footer>{row.attribution}</footer>
                </blockquote>
              ))
            ) : (
              <p>No testimonials are published.</p>
            )
          }
        >
          {({ value: rows, original, field, change }) => {
            const update = (index: number, edit: Partial<TestimonialInput>) =>
              change(rows.map((r, i) => (i === index ? { ...r, ...edit } : r)));
            return (
              <>
                {rows.map((row, index) => {
                  const baseline = original.find((r) => r.id === row.id),
                    needsPermission =
                      !baseline ||
                      row.quote !== baseline.quote ||
                      row.attribution !== baseline.attribution;
                  return (
                    <fieldset key={row.id}>
                      <legend>Testimonial {index + 1}</legend>
                      <label>
                        Quotation
                        <textarea
                          {...field(index + '.quote')}
                          value={row.quote}
                          onChange={(e) =>
                            update(index, { quote: e.target.value, permissionConfirmed: false })
                          }
                        />
                      </label>
                      <label>
                        Attribution
                        <input
                          {...field(index + '.attribution')}
                          value={row.attribution}
                          onChange={(e) =>
                            update(index, {
                              attribution: e.target.value,
                              permissionConfirmed: false,
                            })
                          }
                        />
                      </label>
                      {needsPermission ? (
                        <label>
                          <input
                            type="checkbox"
                            {...field(index + '.permissionConfirmed')}
                            checked={row.permissionConfirmed === true}
                            onChange={(e) =>
                              update(index, { permissionConfirmed: e.target.checked })
                            }
                          />
                          I confirm the client gave permission for this quotation and attribution.
                        </label>
                      ) : (
                        <p>Permission confirmed for this wording.</p>
                      )}
                      <button
                        className="secondary"
                        disabled={!index}
                        onClick={() => change(ordered(moveEarlier(rows, index)))}
                      >
                        Move testimonial {index + 1} up
                      </button>
                      <button
                        className="secondary"
                        onClick={() => change(ordered(rows.filter((r) => r.id !== row.id)))}
                      >
                        Remove testimonial {index + 1}
                      </button>
                    </fieldset>
                  );
                })}
                <button
                  className="secondary"
                  disabled={rows.length >= 12}
                  onClick={() =>
                    change(
                      ordered([
                        ...rows,
                        {
                          id: ulid(),
                          quote: '',
                          attribution: '',
                          sortOrder: rows.length,
                        },
                      ]),
                    )
                  }
                >
                  Add testimonial
                </button>
              </>
            );
          }}
        </PublicationEditor>
      )}
    </>
  );
}
export default function Testimonials() {
  return (
    <AdminLayout>
      <TestimonialsEditor />
    </AdminLayout>
  );
}
