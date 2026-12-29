import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte()],
  // Rutas relativas: el mismo build anda en la raíz y en GitHub Pages, que lo sirve en /solverik/.
  base: './',
  worker: { format: 'es' },
  // cubing.js levanta su propio worker con una URL relativa; el pre-bundle la rompe.
  optimizeDeps: { exclude: ['cubing'] },
  build: {
    target: 'es2023',
    // El worker de cubing.js comparte chunks con la app y ahí no existe `document`: el helper de
    // imports de Vite no puede quedar en el chunk de entrada ni insertar <link rel=modulepreload>.
    modulePreload: false,
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'import-helper', test: /preload-helper/ }] } },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
})
