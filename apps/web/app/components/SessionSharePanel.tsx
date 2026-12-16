import { useEffect, useState } from 'react';
import {
  ownerSessionShareSchema,
  detailsSavedSchema,
  type OwnerSessionShare,
} from '@radiant/shared';
import { apiRequest, APIError } from '../lib/api';

async function readShare(path: string) {
  return ownerSessionShareSchema.parse(await apiRequest(path + '/session-share', { auth: true }));
}
export function SessionSharePanel({
  path,
  clientRevision,
}: {
  path: string;
  clientRevision: string;
}) {
  const [share, setShare] = useState<OwnerSessionShare | null>(null);
  const [message, setMessage] = useState('');
  const [separate, setSeparate] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [review, setReview] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    void readShare(path)
      .then((value) => {
        if (!live) return;
        setShare(value);
        setConfirmed(false);
        setMessage(value.message);
        setSeparate(value.usesSeparateAddress);
        setRecipient(value.usesSeparateAddress ? value.verificationAddress : '');
        setReview(false);
      })
      .catch(() => {
        if (live) {
          setShare(null);
          setNotice('Sharing details could not be loaded.');
        }
      });
    return () => {
      live = false;
    };
  }, [path, clientRevision, reload]);
  async function save(operation: 'details' | 'share' | 'revoke') {
    if (!share || busy) return;
    setBusy(true);
    try {
      const expectedRevision = share.sharingRevision;
      if (operation === 'details') {
        const result = detailsSavedSchema.parse(
          await apiRequest(path + '/session-details', {
            auth: true,
            method: 'PUT',
            body: { expectedRevision, message, recipientEmail: separate ? recipient : null },
          }),
        );
        setShare(result.share);
        setReview(false);
        setNotice(
          result.linkClosed
            ? 'Details saved. The old link is closed. Confirm the address to share a new link.'
            : 'Session details saved.',
        );
      } else {
        const shared = operation === 'share';
        const next = ownerSessionShareSchema.parse(
          await apiRequest(path + '/session-share', {
            auth: true,
            method: 'PUT',
            body: shared
              ? {
                  shared,
                  expectedRevision,
                  addressConfirmed: confirmed,
                  confirmedAddress: share.verificationAddress,
                  reviewedOtherClientCount: share.otherClientCount,
                }
              : { shared, expectedRevision },
          }),
        );
        setShare(next);
        setNotice(shared ? 'Link ready to copy.' : 'Link revoked.');
      }
      setConfirmed(false);
    } catch (error) {
      setConfirmed(false);
      if (error instanceof APIError && [401, 403].includes(error.status)) {
        setShare(null);
        setMessage('');
        setRecipient('');
      } else if (error instanceof APIError && error.status === 400) {
        setNotice(Object.values(error.fields ?? {}).join(' ') || error.message);
      } else {
        try {
          const current = await readShare(path);
          setShare(current);
          setReview(operation === 'details');
          setNotice(
            'Review the current sharing details and confirm any changes before trying again.',
          );
        } catch {
          setShare(null);
          setNotice('The current sharing details could not be loaded.');
        }
      }
    } finally {
      setBusy(false);
    }
  }
  if (!share)
    return (
      <section aria-label="Session sharing">
        <p role="status">{notice || 'Loading sharing details…'}</p>
        {notice && <button onClick={() => setReload((n) => n + 1)}>Reload sharing details</button>}
      </section>
    );
  const dirtyAddress =
    separate !== share.usesSeparateAddress ||
    (separate && recipient.trim() !== share.verificationAddress);
  return (
    <section aria-label="Session sharing">
      <h2>Session sharing</h2>
      <fieldset disabled={busy}>
        <legend>Client-facing details</legend>
        <label>
          Session message for client
          <textarea maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <label>
          <input
            type="checkbox"
            checked={separate}
            onChange={(e) => setSeparate(e.target.checked)}
          />
          Use a separate verification address
        </label>
        {separate && (
          <label>
            Verification email
            <input type="email" value={recipient} onChange={(e) => setRecipient(e.target.value)} />
          </label>
        )}
        {review && (
          <div>
            <p className="message-text">Current message: {share.message || 'None'}</p>
            <p className="message-text">
              Current verification address: {share.verificationAddress}
            </p>
          </div>
        )}
        <button onClick={() => void save('details')}>
          {review ? 'Apply reviewed details' : 'Save session details'}
        </button>
      </fieldset>
      {!share.sharingEnabled && (
        <p>Session sharing is off. You can edit details or revoke a link.</p>
      )}
      {share.linkState === 'replacement_required' && (
        <p>
          A security update closed the previous link. Confirm the address to share a replacement.
        </p>
      )}
      <p className="message-text">Verification address: {share.verificationAddress}</p>
      {share.otherClientCount > 0 && (
        <p>
          {share.otherClientCount} other client{' '}
          {share.otherClientCount === 1 ? 'record uses' : 'records use'} this address.
        </p>
      )}
      {share.sharingEnabled && share.linkState !== 'shared' && (
        <fieldset disabled={busy || dirtyAddress}>
          <legend>Share by private link</legend>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I confirm this address is for this individual client.
          </label>
          <button disabled={!confirmed} onClick={() => void save('share')}>
            {share.linkState === 'replacement_required' ? 'Share a new link' : 'Share link'}
          </button>
        </fieldset>
      )}
      {share.shareUrl && (
        <button
          disabled={busy}
          onClick={() =>
            void navigator.clipboard.writeText(share.shareUrl!).then(
              () => setNotice('Link copied for manual delivery.'),
              () => setNotice('Copy failed. Try copying the link again.'),
            )
          }
        >
          Copy link
        </button>
      )}
      {share.linkState !== 'private' && (
        <button disabled={busy} onClick={() => void save('revoke')}>
          Revoke link
        </button>
      )}
      <p role="status">{notice}</p>
    </section>
  );
}
