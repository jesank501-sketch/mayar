import {
  onRequestPost as handleChatReplyPost,
  onRequestOptions as handleChatReplyOptions,
} from './functions/api/ai/chat-reply.ts';
import {
  onRequestGet as handleHealthGet,
  onRequestOptions as handleHealthOptions,
} from './functions/api/health.ts';

interface WorkerAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface CloudflareWorkerEnv extends Record<string, unknown> {
  ASSETS?: WorkerAssetsBinding;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  GEMINI_API_KEY_1?: string;
  GEMINI_API_KEY_2?: string;
  GEMINI_API_KEY_3?: string;
  GEMINI_API_KEY_4?: string;
  GEMINI_API_KEY_5?: string;
}

const CORS_JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export default {
  async fetch(request: Request, env: CloudflareWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/api/health') {
      if (request.method === 'OPTIONS') {
        return handleHealthOptions();
      }
      if (request.method === 'GET') {
        return handleHealthGet({ request, env });
      }
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: CORS_JSON_HEADERS,
      });
    }

    if (pathname === '/api/ai/chat-reply') {
      if (request.method === 'OPTIONS') {
        return handleChatReplyOptions();
      }
      if (request.method === 'POST') {
        return handleChatReplyPost({ request, env });
      }
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: CORS_JSON_HEADERS,
      });
    }

    if (pathname === '/robots.txt') {
      const origin = url.origin;
      const body = `User-agent: *\nAllow: /\nAllow: /about-us\nAllow: /contact-us\nAllow: /privacy-policy\nAllow: /disclaimer\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`;
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    if (pathname === '/sitemap.xml') {
      const origin = url.origin;
      const lastmod = new Date().toISOString().split('T')[0];
      const urls = [
        { path: '/', changefreq: 'daily', priority: '1.0' },
        { path: '/about-us', changefreq: 'weekly', priority: '0.8' },
        { path: '/contact-us', changefreq: 'weekly', priority: '0.8' },
        { path: '/privacy-policy', changefreq: 'monthly', priority: '0.7' },
        { path: '/disclaimer', changefreq: 'monthly', priority: '0.7' },
      ];
      const urlNodes = urls
        .map(
          (entry) =>
            `  <url>\n    <loc>${origin}${entry.path}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`,
        )
        .join('\n');
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlNodes}\n</urlset>\n`;
      return new Response(xml, {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    if (pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: CORS_JSON_HEADERS,
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
