import fs from 'node:fs';
import path from 'node:path';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  checkAdminDocWithToken,
  type ChatTurnInput,
  collectGeminiApiKeys,
  type FirebaseAppletConfig,
  generateTumpaChatReply,
  isAllowedClientCaller,
  isThreadOwnedByCaller,
  normalizeChatTurns,
  parseTumpaReplyStage,
  resolveGeminiErrorPayload,
  SAFE_ID_REGEX,
  verifyFirebaseIdToken,
} from '../../shared/tumpaAi.ts';

function loadFirebaseConfig(): FirebaseAppletConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(import.meta.dirname ?? process.cwd(), '../../firebase-applet-config.json'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return JSON.parse(fs.readFileSync(candidate, 'utf-8')) as FirebaseAppletConfig;
      }
    } catch {
      // Try next candidate
    }
  }
  throw new Error('firebase-applet-config.json not found');
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  });
}

export default async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const firebaseConfig = loadFirebaseConfig();
    const authHeader = req.headers.get('authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const caller = await verifyFirebaseIdToken(token, firebaseConfig);
    if (!isAllowedClientCaller(caller)) {
      return jsonResponse(401, { error: 'Authentication required' });
    }

    const body = (await req.json().catch(() => null)) as {
      threadId?: unknown;
      clientName?: unknown;
      profileName?: unknown;
      profileTagline?: unknown;
      profileDescription?: unknown;
      profileCustomPrompt?: unknown;
      customPersonaNotes?: unknown;
      replyStage?: unknown;
      knownDays?: unknown;
      diagnostic?: unknown;
      messages?: ChatTurnInput[];
    } | null;

    const threadId = typeof body?.threadId === 'string' ? body.threadId.trim() : '';
    if (!SAFE_ID_REGEX.test(threadId)) {
      return jsonResponse(400, { error: 'Invalid thread identifier' });
    }

    if (!isThreadOwnedByCaller(threadId, caller.uid)) {
      const isBootstrappedAdmin =
        caller.email === BOOTSTRAPPED_ADMIN_EMAIL && caller.emailVerified;
      const isAllowedAdmin =
        isBootstrappedAdmin ||
        (await checkAdminDocWithToken(caller.uid, token, firebaseConfig));
      if (!isAllowedAdmin) {
        return jsonResponse(401, { error: 'Not authorized for this conversation' });
      }
    }

    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    if (rawMessages.length === 0) {
      return jsonResponse(400, { error: 'Conversation messages are required' });
    }

    const profileName = typeof body?.profileName === 'string' ? body.profileName : '';
    const normalizedTurns = normalizeChatTurns(rawMessages, profileName);
    if (
      normalizedTurns.length === 0 ||
      normalizedTurns[normalizedTurns.length - 1].role !== 'user'
    ) {
      return jsonResponse(400, { error: 'Latest message must come from client' });
    }

    const apiKeys = collectGeminiApiKeys(process.env);
    if (apiKeys.length === 0) {
      return jsonResponse(500, {
        error:
          'Netlify-তে GEMINI_API_KEY সেট করা নেই। Site Settings > Environment variables-এ GEMINI_API_KEY যোগ করে পুনরায় deploy করুন।',
      });
    }

    const knownDays =
      typeof body?.knownDays === 'number' && Number.isFinite(body.knownDays)
        ? Math.max(0, Math.min(3650, Math.floor(body.knownDays)))
        : 0;

    const isDiagnostic = body?.diagnostic === true;

    const replyText = await generateTumpaChatReply({
      apiKeys,
      threadId,
      clientName: typeof body?.clientName === 'string' ? body.clientName : '',
      profileName,
      profileTagline: typeof body?.profileTagline === 'string' ? body.profileTagline : '',
      profileDescription:
        typeof body?.profileDescription === 'string' ? body.profileDescription : '',
      profileCustomPrompt:
        typeof body?.profileCustomPrompt === 'string' ? body.profileCustomPrompt : '',
      customPersonaNotes:
        typeof body?.customPersonaNotes === 'string' ? body.customPersonaNotes : '',
      replyStage: parseTumpaReplyStage(body?.replyStage),
      knownDays,
      turns: normalizedTurns,
      allowFallbackOnTransientFailure: !isDiagnostic,
    });

    return jsonResponse(200, { replyText });
  } catch (err) {
    console.error('Netlify AI chat reply failed:', err);
    const { status, error } = resolveGeminiErrorPayload(
      err,
      'Gemini Chat',
      'Could not generate reply right now.',
    );
    return jsonResponse(status, { error });
  }
};
