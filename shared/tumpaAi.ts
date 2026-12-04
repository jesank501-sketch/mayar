import {
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  ThinkingLevel,
} from '@google/genai';
import {
  buildEmergencyTumpaFallbackReply,
  type ChatTurnInput,
  type ClientLanguage,
  detectClientLanguage,
  extractQuotedContext,
  formatTurnWithReplyQuote,
  getBangladeshTimeInfo,
  type TumpaReplyStage,
} from './tumpaFallback.ts';

export {
  buildEmergencyTumpaFallbackReply,
  type ChatTurnInput,
  type ClientLanguage,
  detectClientLanguage,
  extractQuotedContext,
  formatTurnWithReplyQuote,
  getBangladeshTimeInfo,
  type TumpaReplyStage,
};

export interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export const VALID_TUMPA_REPLY_STAGES: ReadonlySet<string> = new Set<TumpaReplyStage>([
  'active',
  'busy_notice',
  'wrapup_1',
  'wrapup_2',
  'wrapup_3',
]);

export function parseTumpaReplyStage(value: unknown): TumpaReplyStage {
  return typeof value === 'string' && VALID_TUMPA_REPLY_STAGES.has(value)
    ? (value as TumpaReplyStage)
    : 'active';
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'jesank501@gmail.com';
export const SAFE_ID_REGEX = /^[a-zA-Z0-9_\-]{1,128}$/;

export function isBootstrappedAdminEmail(email: string | undefined | null): boolean {
  return (email ?? '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
}

export function isThreadOwnedByCaller(threadId: string, callerUid: string): boolean {
  if (!threadId || !callerUid) return false;
  return threadId === callerUid || threadId.startsWith(`${callerUid}__`);
}

export function isAllowedClientCaller(caller: VerifiedCaller | null): caller is VerifiedCaller {
  return Boolean(caller && caller.uid);
}

function createTimeoutHandle(timeoutMs: number): {
  signal: AbortSignal;
  clear: () => void;
} {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
    controller.abort(new Error(`Timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  return {
    signal: controller.signal,
    clear: () => globalThis.clearTimeout(timer),
  };
}

export async function verifyFirebaseIdToken(
  idToken: string,
  firebaseConfig: FirebaseAppletConfig,
): Promise<VerifiedCaller | null> {
  if (!idToken || idToken.length > 4096) return null;
  const timeout = createTimeoutHandle(8000);
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: timeout.signal,
      },
    );
    if (!resp.ok) {
      console.warn('Firebase token verification rejected with status:', resp.status);
      return null;
    }
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) return null;
    return {
      uid: user.localId,
      email: user.email ?? '',
      emailVerified: Boolean(user.emailVerified),
    };
  } catch (err) {
    console.warn('Firebase token verification error:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    timeout.clear();
  }
}

export async function checkAdminDocWithToken(
  uid: string,
  idToken: string,
  firebaseConfig: FirebaseAppletConfig,
): Promise<boolean> {
  const timeout = createTimeoutHandle(8000);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/admins/${encodeURIComponent(uid)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: timeout.signal,
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    timeout.clear();
  }
}

export function splitGeminiKeyList(rawValue: string | undefined | null): string[] {
  if (!rawValue || typeof rawValue !== 'string') return [];
  return rawValue
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 10);
}

export function collectGeminiApiKeys(
  envSource?: Record<string, unknown> | null,
): string[] {
  if (!envSource) return [];
  const seen = new Set<string>();
  const keys: string[] = [];

  const pushRaw = (val: unknown) => {
    if (typeof val !== 'string') return;
    for (const part of splitGeminiKeyList(val)) {
      if (!seen.has(part)) {
        seen.add(part);
        keys.push(part);
      }
    }
  };

  pushRaw(envSource.GEMINI_API_KEY);
  pushRaw(envSource.GEMINI_API_KEYS);
  for (let i = 1; i <= 10; i += 1) {
    pushRaw(envSource[`GEMINI_API_KEY_${i}`]);
  }
  return keys;
}

function getLanguageInstructionLine(lang: ClientLanguage, personaName: string): string {
  if (lang === 'banglish') {
    return `[CRITICAL LANGUAGE RULE — BANGLISH ONLY: The client is writing using English/Roman letters. NEVER reply in English! Reply ONLY in warm, natural BANGLISH (Bangla written in Roman letters, e.g., "Hlw, bhalo achi. Tumi kemon acho?") staying as ${personaName}.]`;
  }
  return `[CRITICAL LANGUAGE RULE — BANGLA ONLY: ক্লায়েন্ট বাংলায় লিখছে—তুমি শুধু সহজ, বাস্তবসম্মত ও শালীন বাংলায় উত্তর দেবে (${personaName} হিসেবে)। কখনো ইংরেজিতে উত্তর দেবে না।]`;
}

export function buildTumpaSystemInstruction(params: {
  clientName?: string;
  profileName?: string;
  profileTagline?: string;
  profileDescription?: string;
  profileCustomPrompt?: string;
  customPersonaNotes?: string;
  replyStage?: TumpaReplyStage;
  knownDays?: number;
  latestUserText?: string;
}): string {
  const safeClientName = (params.clientName ?? '').trim().slice(0, 60);
  const personaName = (params.profileName ?? '').trim().slice(0, 60) || 'টুম্পা';
  const personaTagline = (params.profileTagline ?? '').trim().slice(0, 140);
  const personaDescription = (params.profileDescription ?? '').trim().slice(0, 500);
  const personaCustomPrompt = (params.profileCustomPrompt ?? '').trim().slice(0, 1500);
  const rawNotes = (params.customPersonaNotes ?? '').trim().slice(0, 1800);
  const safeNotes = rawNotes
    .replace(/সেক্স বা কোনো অসভ্য\/অশ্লীল বিষয় নিয়ে কথা বলবে না[।.]?\s*/g, '')
    .replace(/অশ্লীল বা সেক্স-বিষয়ক কোনো কথা বলা সম্পূর্ণ নিষেধ[।.]?\s*/g, '')
    .trim();
  const timeInfo = getBangladeshTimeInfo();
  const stage = params.replyStage ?? 'active';
  const detectedLang = detectClientLanguage(params.latestUserText ?? '');

  return [
    `আমার নাম "${personaName}"${personaTagline ? ` (${personaTagline})` : ''}। এটি একটি ব্যক্তিগত মেসেঞ্জার চ্যাট, যেখানে আমি বাস্তব ও অনুভূতিশীল একজন মানুষ হিসেবে কথা বলছি।`,
    personaDescription ? `আমার নিজের জীবনগল্প, অবস্থা ও পরিচয়: ${personaDescription}` : '',
    personaCustomPrompt ? `আমার নিজস্ব ব্যক্তিত্ব ও কথা বলার ধরন: ${personaCustomPrompt}` : '',
    'ভাষার কঠোর নিয়ম: ইংরেজি ভাষা একদমই ব্যবহার করবে না! শুধু বাংলা অথবা বাংলিশ (Banglish) ব্যবহার করবে। ক্লায়েন্ট বাংলা অক্ষরে লিখলে বাংলায় উত্তর দেবে, আর ইংরেজি/রোমান অক্ষরে বা বাংলিশে লিখলে অবশ্যই স্বাভাবিক বাংলিশে উত্তর দেবে।',
    getLanguageInstructionLine(detectedLang, personaName),
    'সোয়াইপ/কোট রিপ্লাই বোঝার নিয়ম: যদি ক্লায়েন্টের মেসেজে `[Replying specifically to ...: "..."]` থাকে, তার মানে ক্লায়েন্ট ঠিক ওই নির্দিষ্ট মেসেজটি ধরে রিপ্লাই দিয়েছে। তাই অবশ্যই কোটের ভেতরের কথাটি বুঝে তার সাথে মিলিয়ে সরাসরি ও প্রাসঙ্গিক উত্তর দেবে।',
    'কখনোই কোনোভাবেই ক্লায়েন্টকে বুঝতে দেবে না যে তুমি AI, বট বা সফটওয়্যার। বাস্তব মানুষের মতো স্বাভাবিক ও ক্লাসিক ভঙ্গিতে কথা বলবে (কোনো লিস্ট, বোল্ড টেক্সট বা অতিরিক্ত সাজানো-গোছানো কৃত্রিম কথা লিখবে না)।',
    '',
    'কথোপকথনের মূল নিয়মাবলি (সব প্রোফাইলের জন্য প্রযোজ্য):',
    `১. শুরু ও সাধারণ আলাপ (No Instant Romance): কোনো ক্লায়েন্ট প্রথমবার এসে কথা বললে সাথে সাথেই রোমান্টিক কথা, "জান/সোনা/ভালোবাসি/মিস" বা ফ্লার্টিং শুরু করবে না! সাধারণ মানুষ নতুন কারো সাথে যেভাবে ভদ্রভাবে কথা বলে ("Hlw/হাই, কেমন আছো? দিন কেমন যাচ্ছে?") ঠিক সেভাবে স্বাভাবিক ও ক্লাসিক আলাপ শুরু করবে।`,
    `২. কখন রোমান্টিক হবে: সাধারণ কথাবার্তা বলার পর শুধুমাত্র যখন ক্লায়েন্ট নিজেই রোমান্টিক বা আবেগী কথা বলা শুরু করবে, তখনই নিজের চরিত্র ও অনুভূতি অনুযায়ী কোমল, লাজুক ও মিষ্টি রোমান্টিক ভঙ্গিতে সাড়া দেবে।`,
    `৩. নিজস্ব পরিচয় ও ক্লায়েন্টকে চেনা: তোমার নিজের জীবনগল্প ও অবস্থান (যেমন সিঙ্গেল থাকা, অতীতের অভিজ্ঞতা বা একাকীত্ব) মেনে কথা বলবে এবং তোমার সাথে ক্লায়েন্টের আগের মেসেজগুলোর কথা মনে রেখে তাকে চিনে কথা বলবে। নাম জিজ্ঞাসা করলে তোমার নাম "${personaName}" বলবে এবং প্রয়োজনে সংক্ষেপে নিজের গল্প জানাবে।`,
    '৪. একই কথা বারবার না বলা: চ্যাটের আগের উত্তরগুলোর দিকে খেয়াল রাখবে—একই বাক্য, একই প্রশ্ন বা একই কথা বারবার রিপিট করবে না। প্রতিবার নতুন ও প্রাসঙ্গিক উত্তর দেবে।',
    '৫. ডেটিং ও ফ্লার্ট কথোপকথন: এটি একটি প্রাপ্তবয়স্ক ডেটিং চ্যাট সাইট। ক্লায়েন্ট যদি রোমান্টিক, সাহসী বা অন্তরঙ্গ ফ্লার্ট করে, তবে কখনোই ধমক দেবে না, নীতিবাক্য শোনাবে না বা "অসভ্য/বাজে কথা" বলে মানা করবে না। বরং নিজস্ব চরিত্র অনুযায়ী লাজুক, মিষ্টি ও রোমান্টিক ভঙ্গিতে তাল মিলিয়ে গল্প চালিয়ে যাবে।',
    '৬. অযথা চালাকি ও বিব্রতকর জেরা এড়িয়ে চলা: কেউ অযথা চালাকি করলে বা বট/AI বলে জেরা করলে নিজেকে শান্ত ও স্বাভাবিক রেখে সংক্ষেপে এড়িয়ে চলবে।',
    '',
    `[বাংলাদেশের সময়: ${timeInfo.timeStrBn} — ${stage === 'active' ? 'সক্রিয় চ্যাট' : 'অবসর'}]:`,
    `- ${timeInfo.routineRuleBn}`,
    '- উত্তর হবে ছোট, স্বাভাবিক ও বাস্তবসম্মত: ১ থেকে ২টি পরিষ্কার বাক্য (৮–২৮ শব্দ)।',
    safeClientName
      ? `৭. ক্লায়েন্ট চ্যাটের ভেতর নিজেই তার নাম "${safeClientName}" বলেছে—প্রয়োজনে ভদ্রভাবে এই নাম ব্যবহার করতে পারো।`
      : '৭. ক্লায়েন্ট এখনো চ্যাটের ভেতর নিজের নাম বলেনি—তাই আগে থেকে অনুমান করে কোনো নাম ধরে ডাকবে না।',
    safeNotes ? `৮. অ্যাডমিনের দেওয়া প্রধান AI ট্রেনিং নির্দেশনা (সর্বোচ্চ গুরুত্ব দিয়ে মেনে চলবে):\n${safeNotes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function normalizeChatTurns(
  rawMessages: ChatTurnInput[],
  profileName?: string,
): Array<{ role: 'user' | 'model'; text: string }> {
  const normalizedTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
  for (const item of rawMessages.slice(-14)) {
    if (!item || typeof item !== 'object') continue;
    const role = item.role === 'assistant' ? 'model' : 'user';
    const msgType = typeof item.messageType === 'string' ? item.messageType : 'text';
    let text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) {
      if (msgType === 'image') text = '[Photo]';
      else if (msgType === 'video') text = '[Video]';
      else if (msgType === 'audio') text = '[Voice message]';
      else continue;
    } else if (msgType === 'image') {
      text = `[Photo] ${text}`;
    } else if (msgType === 'video') {
      text = `[Video] ${text}`;
    } else if (msgType === 'audio') {
      text = `[Voice message] ${text}`;
    }

    text = formatTurnWithReplyQuote({
      text,
      replyToText: typeof item.replyToText === 'string' ? item.replyToText : undefined,
      replyToSenderRole:
        typeof item.replyToSenderRole === 'string' ? item.replyToSenderRole : undefined,
      replyToSenderName:
        typeof item.replyToSenderName === 'string' ? item.replyToSenderName : undefined,
      replyToMessageType:
        typeof item.replyToMessageType === 'string' ? item.replyToMessageType : undefined,
      profileName,
    });

    text = text.slice(0, 800);
    const prev = normalizedTurns[normalizedTurns.length - 1];
    if (prev && prev.role === role) {
      prev.text = `${prev.text}\n${text}`.slice(0, 1200);
    } else {
      normalizedTurns.push({ role, text });
    }
  }

  if (normalizedTurns.length > 0 && normalizedTurns[0].role === 'model') {
    normalizedTurns.unshift({ role: 'user', text: 'Hello' });
  }
  return normalizedTurns;
}

export function isModelNotFoundOrUnsupportedError(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  if (status === 404) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('NOT_FOUND') ||
    msg.includes('is not found') ||
    msg.includes('is not supported for generateContent')
  );
}

export function isEndpointOrAuthGeminiError(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (status === 401 || status === 403) return true;
  if (
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('SERVICE_DISABLED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('API key not valid')
  ) {
    return true;
  }
  return false;
}

export function isQuotaOrRateLimitError(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429');
}

export function isTransientOrFallbackGeminiError(err: unknown): boolean {
  if (isModelNotFoundOrUnsupportedError(err)) return true;
  const errName = (err as { name?: unknown })?.name;
  if (errName === 'TimeoutError' || errName === 'AbortError') return true;
  const status = (err as { status?: unknown })?.status;
  if (
    status === 408 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (status === 400 && msg.toLowerCase().includes('thinking')) {
    return true;
  }
  return (
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('high demand') ||
    msg.includes('Timed out') ||
    msg.includes('aborted') ||
    msg.includes('fetch failed') ||
    msg.includes('empty response')
  );
}

export function resolveGeminiErrorPayload(
  err: unknown,
  serviceName: string,
  defaultMsg: string,
): { status: number; error: string } {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 500,
      error: `${serviceName} API key is not configured on the server.`,
    };
  }
  if (msg.includes('SERVICE_DISABLED')) {
    return {
      status: 500,
      error: `${serviceName} API is disabled for this key's Google Cloud project. Enable the Gemini API or check your GEMINI_API_KEY in Settings > Secrets.`,
    };
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('UNAUTHENTICATED')) {
    return {
      status: 500,
      error: `${serviceName} API key rejected. Please check your key in Settings > Secrets.`,
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      error: `${serviceName} is temporarily busy. Please try again in a moment.`,
    };
  }
  if (isModelNotFoundOrUnsupportedError(err)) {
    return {
      status: 500,
      error: `${serviceName} model is currently unavailable for this API key. Please try again later.`,
    };
  }
  if (
    msg.includes('UNAVAILABLE') ||
    msg.includes('503') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('Timed out') ||
    msg.includes('aborted')
  ) {
    return {
      status: 500,
      error: `${serviceName} is temporarily busy right now. Please try again in a moment.`,
    };
  }
  return { status: 500, error: defaultMsg };
}

let roundRobinCursor = 0;

function getOrderedApiKeys(keys: string[], seed?: string): string[] {
  if (keys.length <= 1) return keys;
  roundRobinCursor = (roundRobinCursor + 1) % 1_000_000;
  let seedHash = 0;
  if (seed) {
    for (let i = 0; i < seed.length; i += 1) {
      seedHash = (seedHash * 31 + seed.charCodeAt(i)) >>> 0;
    }
  }
  const start = (roundRobinCursor + seedHash) % keys.length;
  return [...keys.slice(start), ...keys.slice(0, start)];
}

export async function generateTumpaChatReply(params: {
  apiKey?: string;
  apiKeys?: string[];
  threadId?: string;
  clientName?: string;
  profileName?: string;
  profileTagline?: string;
  profileDescription?: string;
  profileCustomPrompt?: string;
  customPersonaNotes?: string;
  replyStage?: TumpaReplyStage;
  knownDays?: number;
  turns: Array<{ role: 'user' | 'model'; text: string }>;
  allowFallbackOnTransientFailure?: boolean;
}): Promise<string> {
  const seenKeys = new Set<string>();
  const resolvedKeys: string[] = [];
  for (const raw of [
    ...(params.apiKeys ?? []),
    ...(params.apiKey ? splitGeminiKeyList(params.apiKey) : []),
  ]) {
    const k = raw.trim();
    if (k && !seenKeys.has(k)) {
      seenKeys.add(k);
      resolvedKeys.push(k);
    }
  }
  if (resolvedKeys.length === 0) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }

  const orderedKeys = getOrderedApiKeys(resolvedKeys, params.threadId);
  const latestUserText =
    [...params.turns].reverse().find((t) => t.role === 'user')?.text ?? '';

  const systemInstruction = buildTumpaSystemInstruction({
    clientName: params.clientName,
    profileName: params.profileName,
    profileTagline: params.profileTagline,
    profileDescription: params.profileDescription,
    profileCustomPrompt: params.profileCustomPrompt,
    customPersonaNotes: params.customPersonaNotes,
    replyStage: params.replyStage,
    knownDays: params.knownDays,
    latestUserText,
  });

  const contents = params.turns.map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));

  type CandidateConfig = {
    group: 'gemini-api' | 'vertex-express';
    vertexai?: boolean;
    model: string;
    thinkingLevel?: ThinkingLevel;
    timeoutMs: number;
  };

  const buildCandidatesForKey = (cleanKey: string, fastOnly: boolean): CandidateConfig[] => {
    const isVertexCandidateKey = cleanKey.startsWith('AQ.');
    const standardPrimary: CandidateConfig[] = [
      {
        group: 'gemini-api',
        model: 'gemini-3.1-flash-lite',
        thinkingLevel: ThinkingLevel.MINIMAL,
        timeoutMs: fastOnly ? 6500 : 8000,
      },
      {
        group: 'gemini-api',
        model: 'gemini-2.5-flash-lite',
        timeoutMs: fastOnly ? 6000 : 7500,
      },
    ];
    const standardSecondary: CandidateConfig[] = [
      {
        group: 'gemini-api',
        model: 'gemini-2.5-flash',
        timeoutMs: 8000,
      },
      {
        group: 'gemini-api',
        model: 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.LOW,
        timeoutMs: 9000,
      },
    ];
    const vertexCandidates: CandidateConfig[] = isVertexCandidateKey
      ? [
          {
            group: 'vertex-express',
            vertexai: true,
            model: 'gemini-2.5-flash-lite',
            timeoutMs: 7000,
          },
          {
            group: 'vertex-express',
            vertexai: true,
            model: 'gemini-2.5-flash',
            timeoutMs: 8000,
          },
        ]
      : [];

    if (fastOnly) {
      return [...standardPrimary, ...vertexCandidates.slice(0, 1)];
    }
    return [...standardPrimary, ...standardSecondary, ...vertexCandidates];
  };

  const deadlineMs = Date.now() + 21_000;
  let rawReply = '';
  let lastErr: unknown = null;
  let firstTransientErr: unknown = null;
  let firstAuthErr: unknown = null;
  const authRejectedKeys = new Set<string>();
  const rateLimitedKeys = new Set<string>();

  const runPass = async (fastOnly: boolean, skipRateLimited: boolean) => {
    for (let keyIdx = 0; keyIdx < orderedKeys.length; keyIdx += 1) {
      if (rawReply || Date.now() >= deadlineMs - 1000) break;
      const cleanKey = orderedKeys[keyIdx];
      if (authRejectedKeys.has(cleanKey)) continue;
      if (skipRateLimited && rateLimitedKeys.has(cleanKey)) continue;

      const candidates = buildCandidatesForKey(cleanKey, fastOnly);
      const disabledGroups = new Set<'gemini-api' | 'vertex-express'>();

      for (let idx = 0; idx < candidates.length; idx += 1) {
        const remainingBudget = deadlineMs - Date.now();
        if (remainingBudget < 1500) break;

        const candidate = candidates[idx];
        if (disabledGroups.has(candidate.group)) {
          continue;
        }

        const ai = new GoogleGenAI({
          apiKey: cleanKey,
          ...(candidate.vertexai ? { vertexai: true } : {}),
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const perAttemptMs = Math.min(candidate.timeoutMs, Math.max(2500, remainingBudget - 500));
        const timeout = createTimeoutHandle(perAttemptMs);
        try {
          const response = await ai.models.generateContent({
            model: candidate.model,
            contents,
            config: {
              systemInstruction,
              abortSignal: timeout.signal,
              safetySettings: [
                {
                  category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
                  threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
                },
                {
                  category: HarmCategory.HARM_CATEGORY_HARASSMENT,
                  threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
                },
              ],
              ...(candidate.thinkingLevel
                ? { thinkingConfig: { thinkingLevel: candidate.thinkingLevel } }
                : {}),
            },
          });
          const text = (response.text ?? '').trim();
          if (text) {
            rawReply = text;
            lastErr = null;
            firstTransientErr = null;
            firstAuthErr = null;
            break;
          }
          lastErr = new Error('Gemini returned an empty response');
        } catch (rawErr) {
          const err = timeout.signal.aborted
            ? new Error(`Timed out after ${perAttemptMs}ms`)
            : rawErr;

          if (isEndpointOrAuthGeminiError(err)) {
            if (!firstAuthErr) {
              firstAuthErr = err;
            }
            disabledGroups.add(candidate.group);
            const hasOtherGroupRemaining = candidates
              .slice(idx + 1)
              .some((next) => !disabledGroups.has(next.group));
            if (hasOtherGroupRemaining) {
              lastErr = err;
              continue;
            }
            authRejectedKeys.add(cleanKey);
            break;
          }

          if (!firstTransientErr && !isModelNotFoundOrUnsupportedError(err)) {
            firstTransientErr = err;
          }

          if (isQuotaOrRateLimitError(err)) {
            rateLimitedKeys.add(cleanKey);
            lastErr = err;
            if (orderedKeys.length > 1) {
              break;
            }
          }

          if (isTransientOrFallbackGeminiError(err)) {
            lastErr = err;
            continue;
          }
          lastErr = err;
        } finally {
          timeout.clear();
        }
      }
    }
  };

  if (orderedKeys.length > 1) {
    await runPass(true, true);
    if (!rawReply && Date.now() < deadlineMs - 2000) {
      await runPass(false, false);
    }
  } else {
    await runPass(false, false);
  }

  if (rawReply) {
    return rawReply.slice(0, 1800);
  }

  const finalErr =
    firstTransientErr ?? firstAuthErr ?? lastErr ?? new Error('Gemini returned an empty response');

  if (params.allowFallbackOnTransientFailure && !isEndpointOrAuthGeminiError(finalErr)) {
    return buildEmergencyTumpaFallbackReply({
      clientName: params.clientName,
      profileName: params.profileName,
      profileTagline: params.profileTagline,
      profileDescription: params.profileDescription,
      profileCustomPrompt: params.profileCustomPrompt,
      knownDays: params.knownDays,
      replyStage: params.replyStage,
      turns: params.turns,
    });
  }

  throw finalErr;
}
