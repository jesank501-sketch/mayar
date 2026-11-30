interface CloudflareHealthContext {
  request: Request;
  env?: {
    GEMINI_API_KEY?: string;
  };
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
  const apiKey = context.env?.GEMINI_API_KEY?.trim() ?? '';
  return new Response(
    JSON.stringify({
      ok: true,
      aiConfigured: Boolean(apiKey),
    }),
    {
      status: 200,
      headers: JSON_HEADERS,
    },
  );
}
