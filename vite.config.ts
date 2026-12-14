import { cloudflare } from '@cloudflare/vite-plugin';
import { hubDescriptors } from '@queerglobal/hub-edge/vite';
import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [hubDescriptors(), cloudflare({ viteEnvironment: { name: 'ssr' } }), reactRouter()],
});
