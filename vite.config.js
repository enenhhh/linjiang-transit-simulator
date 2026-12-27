import { startupBake } from './tools/startup-bake.mjs';
import { defineConfig } from 'vite';
import { releaseDefine } from './tools/release.mjs';
export default defineConfig({
  define: releaseDefine,
  plugins: [startupBake()],
  build: { assetsInlineLimit: (file) => /[\\/]bus_safety_recordings[\\/]((left|right)(-short|-safe)?|moving)\.mp3$/.test(file) ? true : undefined },
  server: { watch: { ignored: ['**/test/**', '**/dist/**'] } },
});
