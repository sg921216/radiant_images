import { usePublicContent } from '../../lib/publicContent';
import { InquiryForm } from '../../components/forms/InquiryForm';
import { useLocation } from 'react-router';
import { studioEmail } from '../../lib/metadata';
export default function Contact() {
  const { data, error, refresh, lastEmail } = usePublicContent();
  const { search } = useLocation();
  const email =
    data?.config.publicContactEmail ||
    lastEmail ||
    import.meta.env?.VITE_PUBLIC_CONTACT_EMAIL ||
    studioEmail;
  return (
    <>
      <section className="contact-intro">
        <p className="eyebrow">Let’s make a little room for memories</p>
        <h1>Tell me your story.</h1>
        <p>
          Share what you have in mind. An inquiry starts a conversation; your session is confirmed
          separately with Rebekah.
        </p>
        <p>
          Need to reach Rebekah directly or check whether an inquiry arrived?{' '}
          <a href={`mailto:${email}`}>{email}</a>
        </p>
      </section>
      <div className="contact-form">
        {data || lastEmail ? (
          <>
            {error && (
              <div className="status-panel">
                <p role="status">{error}</p>
                <button onClick={() => void refresh()}>Load the form again</button>
              </div>
            )}
            <InquiryForm
              config={
                data?.config ?? {
                  publicContactEmail: email,
                  timezone: 'America/New_York',
                  shootLocations: [],
                  referralSources: [],
                }
              }
              categories={data?.categories ?? []}
              initialSessionType={new URLSearchParams(search).get('sessionTypeId')}
              refresh={refresh}
              unavailable={Boolean(error)}
            />
          </>
        ) : (
          <div className="status-panel">
            <p role="status">{error || 'Loading the inquiry form…'}</p>
            {error && <button onClick={() => void refresh()}>Load the form again</button>}
          </div>
        )}
      </div>
    </>
  );
}
