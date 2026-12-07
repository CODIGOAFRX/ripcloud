import { defineConfig } from 'vite';
import { BASE } from './shared/contract';

// El Worker recibe la ruta completa (/proyecto/ripcloud/...), así que la interfaz
// se compila dentro de dist/proyecto/ripcloud/.
export default defineConfig({
  root: 'web',
  base: `${BASE}/`,
  build: {
    outDir: `../dist${BASE}`,
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
  },
});
