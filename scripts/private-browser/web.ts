import web from '../../apps/web/worker';
import { isPrivatePath, marketingDocument } from '../../apps/web/app/lib/marketingPaths';
import { apiOrigin, gateway, webOrigin } from './gateway';

export default {
  fetch(request, env) {
    return gateway(request, webOrigin, (forwarded) => {
      const path = new URL(forwarded.url).pathname;
      if (isPrivatePath(path) || marketingDocument(path))
        return web.fetch(forwarded, { ASSETS: env.ASSETS, API_ORIGIN: apiOrigin });
      return env.ASSETS.fetch(forwarded);
    });
  },
} satisfies ExportedHandler<PrivateBrowserWebEnv>;
