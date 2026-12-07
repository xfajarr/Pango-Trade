import { copyFileSync, mkdirSync } from 'node:fs';

const generated = new URL('../packages/sdk/src/generated/', import.meta.url);
mkdirSync(generated, { recursive: true });
copyFileSync(new URL('../target/idl/pango.json', import.meta.url), new URL('pango.json', generated));
copyFileSync(new URL('../target/types/pango.ts', import.meta.url), new URL('pango.ts', generated));
