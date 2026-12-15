/* global window, document, fetch, navigator, location, caches, URLSearchParams, setTimeout */
const progress = document.querySelector('#progress');
const section = document.querySelector('#case');
const openCase = section.querySelector('form');
let readyCase;

// Keep the candidate document and its service-worker observation unchanged.
// Only the tester's click opens a tab. Never click verification or Send.
openCase.addEventListener('submit', (event) => {
  const current = readyCase;
  if (!current || section.hidden || openCase.elements.id.value !== current.next) {
    event.preventDefault();
    return;
  }
  const tab = window.open('', '_blank');
  if (!tab) return; // Keep the ordinary manual workflow if popups are blocked.
  event.preventDefault();
  tab.opener = null;
  const form = tab.document.importNode(openCase, true);
  form.target = '_self';
  form.action = openCase.action;
  form.elements.id.value = current.next;
  tab.document.body.append(form);
  form.submit();
  const deadline = Date.now() + 30000;
  function fillWhenReady() {
    if (tab.closed || Date.now() >= deadline || readyCase?.next !== current.next) return;
    try {
      if (tab.location.href === 'about:blank') return setTimeout(fillWhenReady, 100);
      if (
        tab.location.origin !== location.origin ||
        tab.location.pathname !== '/contact' ||
        new URLSearchParams(tab.location.search).get('trial') !== current.runId
      )
        return;
      const fields = tab.document.querySelector('form[aria-label="Photography inquiry"]')?.elements;
      const values = current.example.fields;
      const session =
        fields?.sessionTypeId &&
        Array.from(fields.sessionTypeId.options).find(
          (option) =>
            option.text === current.example.session &&
            option.value === values.sessionTypeId &&
            !option.disabled,
        );
      if (!session || !fields.firstName || fields.firstName.matches(':disabled'))
        return setTimeout(fillWhenReady, 100);
      // Do not replace an existing draft or a browser autofill.
      for (const field of Array.from(fields)) {
        if (!field.name || field.name === 'cf-turnstile-response') continue;
        if (field.name === 'contactMethod' && field.value === 'email') continue;
        if (field.value && field.value !== String(values[field.name] ?? '')) return;
      }
      // Wait for React to mount the fields specific to the session and children.
      if (fields.sessionTypeId.value !== session.value) {
        fields.sessionTypeId.value = session.value;
        fields.sessionTypeId.dispatchEvent(new tab.Event('change', { bubbles: true }));
        return setTimeout(fillWhenReady, 100);
      }
      const children = tab.document.querySelector(
        'form[aria-label="Photography inquiry"] input[type=checkbox]',
      );
      if (children?.checked && !values.childrenParticipating) return;
      if (values.childrenParticipating && !children?.checked) {
        if (children && !children.disabled) children.click();
        return setTimeout(fillWhenReady, 100);
      }
      for (const [key, value] of Object.entries(values)) {
        if (key === 'childrenParticipating') continue;
        const field = fields.namedItem(key);
        if (!field || field.matches(':disabled')) return setTimeout(fillWhenReady, 100);
        if (field.value === String(value)) continue;
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set;
        setter.call(field, value);
        field.dispatchEvent(
          new tab.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
        );
      }
    } catch {
      // A closed or redirected tab is no longer a target. Never retry a submission.
      return;
    }
  }
  setTimeout(fillWhenReady, 100);
});
let connectedUntil = 0;
async function refresh() {
  const res = await fetch('/trial/status', { cache: 'no-store', redirect: 'error' });
  if (!res.ok) throw Error('Unable to read trial status. Refresh after signing in.');
  const state = await res.json();
  if (state.approvalRequired) {
    readyCase = undefined;
    section.hidden = true;
    progress.textContent =
      'Renew the read-only approval in trial Admin. This page will reopen the current case automatically.';
    return;
  }
  if (Date.now() >= connectedUntil) {
    const api = await fetch(state.apiOrigin + '/trial/ready', {
      credentials: 'include',
      redirect: 'error',
      cache: 'no-store',
    }).catch(() => null);
    if (!api?.ok || (await api.json()).ready !== true) {
      readyCase = undefined;
      section.hidden = true;
      progress.textContent = 'Select Connect the trial API to finish signing in.';
      return;
    }
    connectedUntil = Date.now() + 60000;
  }
  if (state.active && !state.next) {
    readyCase = undefined;
    const reg = await navigator.serviceWorker.getRegistration('/contact');
    if (reg?.active?.scriptURL.startsWith(location.origin + '/trial/observer.js?'))
      await reg.unregister();
    await caches.delete('radiant-t071-' + state.webVersion);
    section.hidden = true;
    progress.textContent =
      'All ten Contact submissions have been recorded. Check the mailbox for each arrival.';
    return;
  }
  const observerPath =
    '/trial/observer.js?' +
    new URLSearchParams({
      api: state.apiOrigin,
      version: state.webVersion,
      run: state.runId,
      revision: '2',
    });
  const registration = await navigator.serviceWorker.register(observerPath, {
    scope: '/contact',
    updateViaCache: 'none',
  });
  const worker = registration.active;
  worker?.postMessage('retry-observations');
  readyCase = undefined;
  section.hidden = true;
  if (!state.active) {
    progress.textContent = 'Signed in. Waiting for the trial to open.';
    return;
  }
  if (state.attempted) {
    progress.textContent =
      'Checking the last submission. Keep this tab open and wait before opening another case.';
    return;
  }
  if (state.readyAt > Date.now()) {
    progress.textContent =
      'Five submissions recorded. The next case opens at ' +
      new Date(state.readyAt).toLocaleTimeString() +
      '.';
    return;
  }
  if (
    !worker ||
    worker.state !== 'activated' ||
    worker.scriptURL !== location.origin + observerPath
  ) {
    progress.textContent = 'Preparing the Contact form.';
    return;
  }
  if (state.example?.fields?.firstName !== state.next) throw Error('Missing trial values');
  const number = state.next.slice(-2);
  progress.textContent =
    'Case ' +
    number +
    ' is ready. ' +
    state.completed +
    ' of 10 submitted. Open one Contact form, check the values below, complete verification and choose Send inquiry once.';
  openCase.querySelector('button').textContent = 'Open Contact for case ' + number;
  readyCase = { next: state.next, runId: state.runId, example: state.example };
  const list = document.getElementById('case-fields');
  list.replaceChildren(
    ...state.example.lines.map((line) => {
      const item = document.createElement('li');
      item.textContent = line;
      return item;
    }),
  );
  document.querySelector('input[name=id]').value = state.next;
  section.hidden = false;
}
async function update() {
  try {
    await refresh();
  } catch {
    readyCase = undefined;
    section.hidden = true;
    progress.textContent =
      'Unable to read trial status. Reconnect the trial API and refresh this page.';
  }
  setTimeout(update, 5000);
}
void update();
