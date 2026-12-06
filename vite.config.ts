import { defineConfig } from 'vite';

// El Worker recibe la ruta completa (/proyecto/ripcloud/...), así que la interfaz
// se compila dentro de dist/proyecto/ripcloud/.
export default defineConfig({
  root: 'web',
  base: '/proyecto/ripcloud/',
  build: {
    outDir: '../dist/proyecto/ripcloud',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
  },
});
