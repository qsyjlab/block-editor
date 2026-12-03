import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'

export default defineConfig({
  root: __dirname,
  css: {
    postcss: {
      plugins: [
        tailwindcss({
          config: resolve(__dirname, 'tailwind.config.js'),
          content: [resolve(__dirname, 'src/**/*.{js,ts,jsx,tsx}')],
        }),
        autoprefixer(),
      ],
    },
  },
  build: {
    outDir: resolve(__dirname, 'bundle'),
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: resolve(__dirname, 'src/lib.ts'),
      name: 'BlockEditor',
      formats: ['es', 'umd'],
      fileName: (format) => `block-editor.${format}.js`,
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name?.endsWith('.css')) return 'block-editor.css'
          return 'assets/[name]-[hash][extname]'
        },
      },
    },
  },
})
