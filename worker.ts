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

export interface CloudflareWorkerEnv {
  ASSETS?: WorkerAssetsBinding;
  GEMINI_API_KEY?: string;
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
