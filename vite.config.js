import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages では https://ito-lab-junshin.github.io/icu-vent-sim/ で公開するため base を指定
export default defineConfig({
  plugins: [react()],
  // VITE_BASE=./ を付けると、置き場所によらず動く形でビルドする（アーティファクト用）
  base: process.env.VITE_BASE ?? '/icu-vent-sim/',
});
