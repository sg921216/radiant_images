import { SERVICE_CATEGORY_IDS, type Client } from '@radiant/shared';
import { useOwnerCategories } from '../../lib/ownerCategories';
export const emptyClient = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  sessionTypeId: String(SERVICE_CATEGORY_IDS.family),
  sessionDate: '',
  notes: '',
};
export type ClientDraft = typeof emptyClient;
export function clientDraft(client: Client): ClientDraft {
  return {
    firstName: client.firstName,
    lastName: client.lastName,
    email: client.email,
    phone: client.phone ?? '',
    sessionTypeId: client.sessionTypeId,
    sessionDate: client.sessionDate ?? '',
    notes: client.notes,
  };
}
export function ClientFields({
  draft,
  onChange,
  retained,
}: {
  draft: ClientDraft;
  onChange: (draft: ClientDraft) => void;
  retained?: Pick<Client, 'sessionTypeId' | 'sessionTypeName'>;
}) {
  const { categories, error } = useOwnerCategories();
  const labels = {
    firstName: 'Client first name',
    lastName: 'Client last name',
    email: 'Client email',
    phone: 'Client phone (optional)',
    sessionTypeId: 'Session type',
    sessionDate: 'Session date (optional)',
    notes: 'Client notes',
  };
  return (
    <div className="form-grid">
      {error && <p role="alert">{error}</p>}
      {(Object.keys(labels) as (keyof ClientDraft)[]).map((key) => (
        <div className={`field ${key === 'notes' ? 'full-width' : ''}`} key={key}>
          <label htmlFor={`client-${key}`}>{labels[key]}</label>
          {key === 'sessionTypeId' ? (
            <select
              id={`client-${key}`}
              value={draft[key]}
              onChange={(event) => onChange({ ...draft, [key]: event.target.value })}
            >
              {retained && !categories.some((c) => c.id === retained.sessionTypeId) && (
                <option value={retained.sessionTypeId}>{retained.sessionTypeName}</option>
              )}
              {categories
                .filter((c) => c.offerForInquiries || c.id === retained?.sessionTypeId)
                .map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                    {type.offerForInquiries ? '' : ' (withdrawn)'}
                  </option>
                ))}
            </select>
          ) : key === 'notes' ? (
            <textarea
              id={`client-${key}`}
              value={draft[key]}
              maxLength={4000}
              onChange={(event) => onChange({ ...draft, [key]: event.target.value })}
            />
          ) : (
            <input
              id={`client-${key}`}
              type={
                key === 'email'
                  ? 'email'
                  : key === 'sessionDate'
                    ? 'date'
                    : key === 'phone'
                      ? 'tel'
                      : 'text'
              }
              maxLength={key === 'email' ? 254 : key === 'phone' ? 20 : 80}
              value={draft[key]}
              onChange={(event) => onChange({ ...draft, [key]: event.target.value })}
            />
          )}
        </div>
      ))}
    </div>
  );
}
