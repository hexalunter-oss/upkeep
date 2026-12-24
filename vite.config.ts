import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained dist/index.html: host it anywhere, or just open the file.
export default defineConfig({ base: './', plugins: [react(), viteSingleFile()] });
