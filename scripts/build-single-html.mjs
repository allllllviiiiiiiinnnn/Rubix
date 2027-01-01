import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { build } from 'vite';

const ROOT = process.cwd();
const OUT_DIR = path.resolve(ROOT, 'dist-single');
const FINAL_HTML = path.resolve(ROOT, 'rubix.html');

async function buildSingleHtml() {
  if (fs.existsSync(OUT_DIR)) {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  }

  await build({
    configFile: false,
    root: ROOT,
    base: './',
    plugins: [react(), tailwindcss()],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: { '@': ROOT },
    },
    build: {
      outDir: OUT_DIR,
      emptyOutDir: true,
      target: 'es2020',
      assetsInlineLimit: 100_000_000,
      cssCodeSplit: false,
      minify: 'esbuild',
      rolldownOptions: {
        output: {
          codeSplitting: false,
        },
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  const indexPath = path.resolve(OUT_DIR, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');

  // Inline local favicon SVG as data URL and remove external manifest/apple icon refs
  const iconSvgPath = path.resolve(ROOT, 'public/icon.svg');
  if (fs.existsSync(iconSvgPath)) {
    const svgB64 = fs.readFileSync(iconSvgPath).toString('base64');
    html = html.replace(
      /<link\s+rel="icon"[^>]*href="\/icon\.svg"[^>]*\/?>/i,
      `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${svgB64}" />`,
    );
  }
  html = html.replace(/<link\s+rel="apple-touch-icon"[^>]*\/?>\s*/gi, '');

  // Inline stylesheets
  html = html.replace(
    /<link\s+[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*\/?>/gi,
    (fullMatch, href) => {
      if (/^https?:\/\//i.test(href)) return fullMatch;
      const cleanHref = href.replace(/^\.?\//, '');
      const cssFile = path.resolve(OUT_DIR, cleanHref);
      if (!fs.existsSync(cssFile)) return fullMatch;
      const cssContent = fs.readFileSync(cssFile, 'utf8').replace(/<\/style/gi, '<\\/style');
      return `<style>${cssContent}</style>`;
    },
  );

  // Inline JS modules
  html = html.replace(
    /<script\s+type="module"[^>]*src="([^"]+)"[^>]*><\/script>/gi,
    (fullMatch, src) => {
      if (/^https?:\/\//i.test(src)) return fullMatch;
      const cleanSrc = src.replace(/^\.?\//, '');
      const jsFile = path.resolve(OUT_DIR, cleanSrc);
      if (!fs.existsSync(jsFile)) return fullMatch;
      const jsContent = fs.readFileSync(jsFile, 'utf8').replace(/<\/script/gi, '<\\/script');
      return `<script type="module">${jsContent}</script>`;
    },
  );

  // Remove any leftover modulepreload links pointing to local chunks
  html = html.replace(/<link\s+rel="modulepreload"[^>]*\/?>\s*/gi, '');

  // Flag standalone single-file mode before React boots
  html = html.replace(
    '</head>',
    '  <script>window.__RUBIX_STANDALONE__ = true;</script>\n  </head>',
  );

  fs.writeFileSync(FINAL_HTML, html, 'utf8');
  fs.rmSync(OUT_DIR, { recursive: true, force: true });

  const sizeKb = (fs.statSync(FINAL_HTML).size / 1024).toFixed(1);
  console.log(`Built standalone single HTML: rubix.html (${sizeKb} KB)`);

  // Also bundle ready-to-deploy EdgeOne Pages/Makers zip (index.html + edge-functions/api/[[default]].js)
  const edgeApiPath = path.resolve(ROOT, 'functions', 'api', '[[default]].js');
  const zipPath = path.resolve(ROOT, 'rubix-edgeone.zip');
  if (fs.existsSync(edgeApiPath)) {
    const { execFileSync } = await import('node:child_process');
    const setupText = [
      'Rubix on EdgeOne Pages / Makers (No Firebase, No Gmail, No MFA)',
      '===============================================================',
      '',
      '1. On pages.edgeone.ai (EdgeOne Makers), open your project (or Create Project -> Direct Upload).',
      '2. Upload this zip (with index.html and edge-functions/ directly at the top level).',
      '3. In KV Storage, create a KV namespace and bind it to your project as: RUBIX_KV',
      '4. Redeploy your site.',
      '',
      'Player accounts, sequential IDs (1, 2, 3...), friends, and avatars',
      'are now saved directly on your EdgeOne site across every browser.',
      '',
    ].join('\n');
    const setupPath = path.resolve(ROOT, 'EDGEONE-SETUP.txt');
    fs.writeFileSync(setupPath, setupText, 'utf8');
    execFileSync('python3', [
      '-c',
      [
        'import zipfile, sys',
        'z = zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED)',
        'z.write(sys.argv[2], "index.html")',
        'z.write(sys.argv[3], "edge-functions/api/[[default]].js")',
        'z.write(sys.argv[4], "EDGEONE-SETUP.txt")',
        'z.close()',
      ].join('; '),
      zipPath,
      FINAL_HTML,
      edgeApiPath,
      setupPath,
    ]);
    fs.rmSync(setupPath, { force: true });
    const zipKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
    console.log(`Built EdgeOne Pages bundle: rubix-edgeone.zip (${zipKb} KB)`);
  }
}

buildSingleHtml().catch((err) => {
  console.error('Single-HTML build failed:', err);
  process.exit(1);
});
