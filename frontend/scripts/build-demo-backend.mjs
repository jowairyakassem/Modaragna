// Bundles every backend service (and the demo seed) into frontend/demo/ so the web app can
// run them in-process on Vercel (DEMO_IN_PROCESS=true). Each service keeps its folder layout
// (demo/services/<name>/src/index.mjs next to demo/services/<name>/migrations) because
// services find their migrations relative to their own file. Demo only: production runs
// each service in its own container.
import { build } from 'esbuild';
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(web, '..');
const out = path.join(web, 'demo');
await rm(out, { recursive: true, force: true });

const HOST = ['@node-rs/argon2', 'pdfkit', 'nodemailer', 'postgres'];
const hostDeps = {
  name: 'host-deps',
  setup(b) {
    b.onResolve({ filter: new RegExp(`^(${HOST.map((h) => h.replace(/[/@-]/g, '\\$&')).join('|')})$`) }, (a) => ({ path: a.path, namespace: 'host' }));
    b.onLoad({ filter: /.*/, namespace: 'host' }, (a) => ({
      contents: `const m = globalThis.__modaragnaHostDeps[${JSON.stringify(a.path)}]; module.exports = (m && m.default) || m;`,
      loader: 'js',
    }));
  },
};
const entries = [];
for (const dir of await readdir(path.join(repo, 'services'))) {
  const src = path.join(repo, 'services', dir, 'src');
  entries.push({ name: dir, entry: path.join(src, dir === 'user-service' ? 'app.ts' : 'main.ts'), outfile: path.join(out, 'services', dir, 'src', 'index.mjs') });
  await mkdir(path.join(out, 'services', dir), { recursive: true });
  await cp(path.join(repo, 'services', dir, 'migrations'), path.join(out, 'services', dir, 'migrations'), { recursive: true });
}
entries.push({ name: 'user-config', entry: path.join(repo, 'services/user-service/src/config.ts'), outfile: path.join(out, 'services/user-service/src/config.mjs') });
entries.push({ name: 'seed', entry: path.join(repo, 'tools/seed/src/seed.ts'), outfile: path.join(out, 'tools/seed/src/index.mjs') });

await Promise.all(
  entries.map((e) =>
    build({
      entryPoints: [e.entry],
      outfile: e.outfile,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'esm',
      // Native or data-file packages stay outside the bundle; the web app depends on them directly.
      // The web app loads these and hands them over (lib/demo-backend.ts), because bare imports
      // from demo/ cannot resolve inside Vercel's traced output.
      plugins: [hostDeps],
      banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
      logLevel: 'warning',
    }),
  ),
);
console.log(`demo backend: ${entries.length} bundles in ${path.relative(repo, out)}`);
