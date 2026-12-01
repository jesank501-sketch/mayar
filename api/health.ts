import { collectGeminiApiKeys } from '../shared/tumpaAi.ts';

export async function GET(): Promise<Response> {
  const keys = collectGeminiApiKeys(process.env);
  return new Response(
    JSON.stringify({
      ok: true,
      aiConfigured: keys.length > 0,
      keyCount: keys.length,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    },
  );
}
