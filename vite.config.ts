import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

function productionCspPlugin(): Plugin {
  return {
    name: 'kinetic8-prod-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const csp = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: blob:",
        "worker-src 'self' blob:",
        "connect-src 'self' blob: ws: wss: http://127.0.0.1:* http://localhost:* https://*.supabase.co",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ');
      return html.replace(
        '<head>',
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      );
    },
  };
}

/**
 * Rewrites `import { IconA, IconB as Alias } from 'lucide-react'` during build
 * into direct `lucide-react/icons/<file>.js` imports so Rollup transforms ~38 icons
 * instead of all 1,561 barrel files — dramatically reducing Render Free-tier RAM.
 */
function lucideDirectIconsPlugin(): Plugin {
  let exportMap: Map<string, string> | null = null;

  const getMap = () => {
    if (exportMap) return exportMap;
    exportMap = new Map();
    const indexPath = path.resolve(__dirname, 'node_modules/lucide-react/dist/esm/lucide-react.js');
    if (!fs.existsSync(indexPath)) return exportMap;
    const raw = fs.readFileSync(indexPath, 'utf8');
    const lineRe = /^export\s+\{([^}]+)\}\s+from\s+'\.\/icons\/([^']+)';/gm;
    let m: RegExpExecArray | null;
    while ((m = lineRe.exec(raw))) {
      const specifiers = m[1].split(',');
      const fileSlug = m[2].replace(/\.js$/, '');
      for (const spec of specifiers) {
        const asMatch = spec.match(/default\s+as\s+([A-Za-z0-9_]+)/);
        if (asMatch) exportMap.set(asMatch[1], fileSlug);
      }
    }
    return exportMap;
  };

  return {
    name: 'kinetic8-lucide-direct',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('node_modules') || !/\.(tsx|ts|jsx|js)$/.test(id)) return null;
      if (!code.includes('lucide-react')) return null;

      const map = getMap();
      if (map.size === 0) return null;

      let changed = false;
      const out = code.replace(
        /import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"]\s*;?/g,
        (full, inner) => {
          const items = inner
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean);
          const rewrites: string[] = [];
          for (const item of items) {
            if (item.startsWith('type ')) return full;
            const parts = item.split(/\s+as\s+/);
            const orig = parts[0].trim();
            const local = (parts[1] || orig).trim();
            const slug = map.get(orig);
            if (!slug) return full;
            rewrites.push(`import ${local} from 'lucide-react/icons/${slug}';`);
          }
          changed = true;
          return rewrites.join('\n');
        },
      );
      return changed ? { code: out, map: null } : null;
    },
  };
}

export default defineConfig({
  plugins: [lucideDirectIconsPlugin(), react(), tailwindcss(), productionCspPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@shared': path.resolve(__dirname, './shared'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    reportCompressedSize: false,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three', '@react-three/fiber'],
          motion: ['framer-motion'],
        },
      },
    },
  },
});
