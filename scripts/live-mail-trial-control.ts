import { WorkerEntrypoint } from 'cloudflare:workers';
import type { TrialPort } from './live-mail-trial';
import { privateTrialPort, type TargetBindings } from './live-mail-trial-target';
import { submitTrialContact } from './private-browser/live-trial-contact';
import { launch, type BrowserWorker } from '@cloudflare/playwright';

export default class TrialControl extends WorkerEntrypoint<
  TargetBindings & { BROWSER: BrowserWorker }
> {
  private get port() {
    return privateTrialPort(this.env, async (target, candidate, id) => {
      const browser = await launch(this.env.BROWSER);
      try {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        return await submitTrialContact(await context.newPage(), target, candidate, id);
      } finally {
        // Let the target persist the observed response even if browser teardown is interrupted.
        this.ctx.waitUntil(browser.close());
      }
    });
  }
  inspect(...args: Parameters<TrialPort['inspect']>) {
    return this.port.inspect(...args);
  }
  acquireHold(...args: Parameters<TrialPort['acquireHold']>) {
    return this.port.acquireHold(...args);
  }
  setMode(...args: Parameters<TrialPort['setMode']>) {
    return this.port.setMode(...args);
  }
  dispatch(...args: Parameters<TrialPort['dispatch']>) {
    return this.port.dispatch(...args);
  }
  reconcile(...args: Parameters<TrialPort['reconcile']>) {
    return this.port.reconcile(...args);
  }
  releaseHold(...args: Parameters<TrialPort['releaseHold']>) {
    return this.port.releaseHold(...args);
  }
  fetch() {
    return new Response(null, { status: 404 });
  }
}
