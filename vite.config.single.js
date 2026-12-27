import { startupBake } from './tools/startup-bake.mjs';
import { defineConfig } from 'vite';
import { releaseDefine } from './tools/release.mjs';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 单文件构建：所有 JS/CSS 内联进一个 index.html，可直接用浏览器打开（含手机）
export default defineConfig({
  define: releaseDefine,
  base: './',
  plugins: [startupBake(), viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    outDir: 'dist_single',
    emptyOutDir: true,
    target: 'es2019',
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    chunkSizeWarningLimit: 100000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
