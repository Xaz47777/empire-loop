// Copies the deterministic engine into the Supabase Edge Function bundle so the SERVER runs
// exactly the same rules code as the clients. Run after any engine change: `npm run sync-engine`.
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src', 'engine');
const dst = join(root, 'supabase', 'functions', '_shared', 'engine');
rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true });
console.log(`engine synced → ${dst}`);
