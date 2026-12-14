import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  // com as 956 cidades, os testes que pontuam o grupo inteiro várias vezes passam dos 5 segundos de praxe
  test: { environment: 'node', include: ['src/**/*.test.ts'], testTimeout: 60000 },
});
