import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('/@mui/') || id.includes('/@emotion/')) {
              return 'vendor-mui';
            }
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/react-router')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/@supabase/')) {
              return 'vendor-supabase';
            }
            if (id.includes('/@tiptap/') || id.includes('/prosemirror-')) {
              return 'vendor-tiptap';
            }
            if (id.includes('/marked/') || id.includes('/dompurify/')) {
              return 'vendor-sanitize';
            }
          }
          return undefined;
        },
      },
    },
  },
});
