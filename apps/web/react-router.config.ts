import type { Config } from '@react-router/dev/config';
import { marketingPaths } from './app/lib/marketingPaths';
export default {
  ssr: false,
  basename: '/',
  prerender: [...marketingPaths],
} satisfies Config;
