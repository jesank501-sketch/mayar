import { collectGeminiApiKeys } from '../../shared/tumpaAi.ts';

interface CloudflareHealthContext {
  request: Request;
  env?: Record<string, unknown>;
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: JSON_HEADERS });
}

export async function onRequestGet(context: CloudflareHealthContext): Promise<Response> {
  const keys = collectGeminiApiKeys(context.env);
  return new Response(
    JSON.stringify({
      ok: true,
      aiConfigured: keys.length > 0,
      keyCount: keys.length,
    }),
    {
      status: 200,
      headers: JSON_HEADERS,
    },
  );
}
