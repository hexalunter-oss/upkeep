import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readerStamp } from './scripts/reader.mts';

// One self-contained dist/index.html: host it anywhere, or just open the file.
export default defineConfig({ base: './', plugins: [react(), viteSingleFile()], define: { __READER__: JSON.stringify(readerStamp()) } });
