import type { Config } from '@react-router/dev/config';

/** Server rendering on Workers; the Cloudflare Vite plugin owns the SSR environment. */
export default {
  ssr: true,
} satisfies Config;
