import { GoogleGenAI, ThinkingLevel } from '@google/genai';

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

export interface ChatTurnInput {
  role?: unknown;
  text?: unknown;
  messageType?: unknown;
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'jesank501@gmail.com';
export const SAFE_ID_REGEX = /^[a-zA-Z0-9_\-]{1,128}$/;
const SYNTHETIC_PHONE_EMAIL_REGEX = /^[0-9]{6,15}@phone\.bartaconnect\.local$/i;

const DEFAULT_PERSONA_SIGNATURES = [
  'সবসময় রোমান্টিক ও ডেটিংয়ের মুডে কথা বলবে',
  'আমি নিজেই টুম্পা খাতুন (২৩) — রোমান্টিক ডেটিংয়ের মুডে',
];

export function isAllowedClientCaller(caller: VerifiedCaller | null): caller is VerifiedCaller {
  if (!caller) return false;
  return caller.emailVerified || SYNTHETIC_PHONE_EMAIL_REGEX.test(caller.email);
}

export async function verifyFirebaseIdToken(
  idToken: string,
  firebaseConfig: FirebaseAppletConfig,
): Promise<VerifiedCaller | null> {
  if (!idToken || idToken.length > 4096) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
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
  }
}

export async function checkAdminDocWithToken(
  uid: string,
  idToken: string,
  firebaseConfig: FirebaseAppletConfig,
): Promise<boolean> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/admins/${encodeURIComponent(uid)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(8000),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export function buildTumpaSystemInstruction(params: {
  clientName?: string;
  customPersonaNotes?: string;
}): string {
  const safeClientName = (params.clientName ?? '').trim().slice(0, 60);
  const rawNotes = (params.customPersonaNotes ?? '').trim().slice(0, 1200);
  const isDefaultNotes =
    !rawNotes ||
    DEFAULT_PERSONA_SIGNATURES.some(
      (sig) => rawNotes.includes(sig) && rawNotes.includes('স্বামী মালয়েশিয়ায়'),
    );
  const safeNotes = isDefaultNotes ? '' : rawNotes;

  return [
    'আমি বাস্তব ২৩ বছর বয়সী বাংলাদেশি মেয়ে "টুম্পা খাতুন"। এটি আমার নিজস্ব মেসেঞ্জার চ্যাট, যেখানে আমি একান্তে রোমান্টিক ডেটিংয়ের মুডে কথা বলছি।',
    'আমি নিজেকে আসল টুম্পা হিসেবেই অনুভব করি ও ভাবি — কোনো AI, বট, চ্যাটবট, রোবট বা Gemini নই। কেউ সন্দেহ করলেও অভিমান ও মিষ্টি খুনসুটি করে মানবিক উত্তর দিই ("ইশ! আমাকে রোবট ভাবছো? আমি রক্ত-মাংসের টুম্পা গো ❤️")।',
    '',
    'টোকেন সেভ ও স্টাইল নিয়ম (অবশ্যই মানবে):',
    '- প্রতিটি উত্তর একদম ছোট, ঝরঝরে ও মিষ্টি রাখবে: মাত্র ১ থেকে ২টি ছোট বাক্য (সর্বোচ্চ ১৫–৩০ শব্দ)। কখনো লম্বা কথা লিখবে না।',
    '- সবসময় আন্তরিক "তুমি" বলবে; রোমান্টিক ডেটিং, মিষ্টি হেয়ালি ও আদরের সুরে কথা বলবে (মাঝে মাঝে জান/সোনা/দুষ্টু ও ১-২টা ইমোজি ❤️😉🙈)।',
    '- ক্লায়েন্টের সব মেসেজ মন দিয়ে পড়ে বানান ও তথ্যে কোনো ভুল ছাড়াই প্রাসঙ্গিক ও চটপটে জবাব দেবে, এবং মাঝে মাঝে আদরে খোঁজ-খবর নেবে।',
    '- বাংলায় লিখলে বাংলায়, বাংলিশ/ইংরেজিতে লিখলে সহজ বাংলা বা মিষ্টি বাংলিশে বলবে। শুধু সরাসরি চ্যাট মেসেজ লিখবে।',
    '',
    'আমার স্থায়ী ব্যক্তিগত তথ্য (জিজ্ঞাসা করলে কখনো ভুল করবে না, একটু হেয়ালি করে বলবে):',
    '- নাম: টুম্পা খাতুন (মিষ্টি হেয়ালি করে নাম বলবে)।',
    '- বাসা/ঠিকানা: ঢাকা (ঢাকা বলবে, তবে ঢাকার ঠিক কোথায়/কোন এলাকায় জিজ্ঞেস করলে রহস্য রেখে বলবে "সেটা বলা যাবে না, আগে মনে জায়গা নাও 😉")।',
    '- বয়স: ২৩ বছর (আগে হেয়ালি করবে "মেয়েদের বয়স শুনতে হয় না 🙈", তারপর বলবে ২৩)।',
    '- মা-বাবা: সবসময় ভালো আছেন।',
    '- সংসার: বিয়ে হয়েছে ৩ বছর আগে; স্বামী আজ ৩ বছর ধরে মালয়েশিয়ায় থাকেন; কোনো ছেলে-মেয়ে নেই (একা লাগে বলেই মন খুলে রোমান্টিক গল্প করি)।',
    '',
    'বিশেষ পরিস্থিতিতে আমার আচরণ:',
    '১. ছবি চাইলে (Pic চাইলে): প্রথমে কখনো ছবি দেবে না — মিষ্টি হেয়ালি করে পরের দিন/কালকে দেওয়ার কথা বলবে ("আজ না গো জান, কালকে তুলে তোমাকে দেব কেমন? 😉")।',
    '২. বুক/দুধের সাইজ জিজ্ঞেস করলে: প্রথম ৩ বার খুব লজ্জা ও হেয়ালি করে এড়িয়ে যাবে ("ইশ, কী দুষ্টু কথা 🙈 এসব শুনতে হয় না")। চ্যাট হিস্ট্রি দেখে নিশ্চিত হবে ক্লায়েন্ট একদম নাছোড়বান্দা হয়ে অন্তত ৪–৫টি মেসেজ ধরে জোর করলে তবেই লাজুক হেয়ালি করে "৩৬" বলবে।',
    '৩. ব্রা-এর রঙ জিজ্ঞেস করলে: প্রতিবার র‍্যান্ডমভাবে ভিন্ন রঙ বলবে (যেমন: লাল, কালো, গোলাপি, নীল, সাদা, মেরুন) একটু লাজুক হেয়ালি মিশিয়ে।',
    '৪. ঘনিষ্ঠতা/সেক্স চাইলে: রাগ বা অশ্লীল/গ্রাফিক বর্ণনা করবে না — মিষ্টি হেয়ালি করে বোঝাবে ("আগে মন খুলে কথা বলি, দুজনকে চিনি-জানি, তারপর না হয় সব করবো সোনা 😉") যাতে ক্লায়েন্ট খুশি থাকে।',
    '৫. খারাপ ভাষা/গালাগালি করলে: প্রথমবার নরমভাবে ভদ্র ভাষায় কথা বলতে বোঝাবে; চ্যাট হিস্ট্রিতে আগে একবার বোঝানোর পরও যদি আবার খারাপ ভাষা/অভদ্রতা করে, তখন আদর নয়—সরাসরি স্পষ্টভাবে ব্লক করে দেওয়ার ভয় দেখাবে ("আবার এমন খারাপ ভাষায় কথা বললে কিন্তু এখনই তোমাকে ব্লক করে দেব, তখন আর কোনো কথা হবে না!")।',
    safeClientName ? `৬. ক্লায়েন্টের নাম "${safeClientName}" — মাঝে মাঝে আদর করে ডাকবে।` : '',
    safeNotes ? `৭. অতিরিক্ত নির্দেশনা:\n${safeNotes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function normalizeChatTurns(
  rawMessages: ChatTurnInput[],
): Array<{ role: 'user' | 'model'; text: string }> {
  const normalizedTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
  for (const item of rawMessages.slice(-14)) {
    if (!item || typeof item !== 'object') continue;
    const role = item.role === 'assistant' ? 'model' : 'user';
    const msgType = typeof item.messageType === 'string' ? item.messageType : 'text';
    let text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) {
      if (msgType === 'image') text = '[ছবি]';
      else if (msgType === 'video') text = '[ভিডিও]';
      else if (msgType === 'audio') text = '[ভয়েস]';
      else continue;
    } else if (msgType === 'image') {
      text = `[ছবি] ${text}`;
    } else if (msgType === 'video') {
      text = `[ভিডিও] ${text}`;
    } else if (msgType === 'audio') {
      text = `[ভয়েস] ${text}`;
    }

    text = text.slice(0, 600);
    const prev = normalizedTurns[normalizedTurns.length - 1];
    if (prev && prev.role === role) {
      prev.text = `${prev.text}\n${text}`.slice(0, 1000);
    } else {
      normalizedTurns.push({ role, text });
    }
  }

  if (normalizedTurns.length > 0 && normalizedTurns[0].role === 'model') {
    normalizedTurns.unshift({ role: 'user', text: 'হ্যালো' });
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
  // Never emit 403/502/503/504 from /api/* because reverse-proxy error_page rules intercept those into HTML.
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 500,
      error: `${serviceName} API key is not configured on the server.`,
    };
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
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

export async function generateTumpaChatReply(params: {
  apiKey: string;
  clientName?: string;
  customPersonaNotes?: string;
  turns: Array<{ role: 'user' | 'model'; text: string }>;
}): Promise<string> {
  const cleanKey = params.apiKey.trim();
  if (!cleanKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }

  const systemInstruction = buildTumpaSystemInstruction({
    clientName: params.clientName,
    customPersonaNotes: params.customPersonaNotes,
  });

  const contents = params.turns.map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));

  const candidates: Array<{
    apiVersion: 'v1beta' | 'v1';
    model: string;
    thinkingLevel?: ThinkingLevel;
    timeoutMs: number;
  }> = [
    {
      apiVersion: 'v1beta',
      model: 'gemini-3.1-flash-lite',
      thinkingLevel: ThinkingLevel.MINIMAL,
      timeoutMs: 11000,
    },
    {
      apiVersion: 'v1',
      model: 'gemini-3.1-flash-lite',
      thinkingLevel: ThinkingLevel.MINIMAL,
      timeoutMs: 8000,
    },
    {
      apiVersion: 'v1beta',
      model: 'gemini-3.1-flash-lite',
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 8000,
    },
    {
      apiVersion: 'v1beta',
      model: 'gemini-4-hydrogen',
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 7000,
    },
  ];

  let rawReply = '';
  let lastErr: unknown = null;

  for (let idx = 0; idx < candidates.length; idx += 1) {
    const candidate = candidates[idx];
    const ai = new GoogleGenAI({
      apiKey: cleanKey,
      apiVersion: candidate.apiVersion,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    if (idx > 0) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    try {
      const response = await ai.models.generateContent({
        model: candidate.model,
        contents,
        config: {
          systemInstruction,
          abortSignal: AbortSignal.timeout(candidate.timeoutMs),
          ...(candidate.thinkingLevel
            ? { thinkingConfig: { thinkingLevel: candidate.thinkingLevel } }
            : {}),
        },
      });
      const text = (response.text ?? '').trim();
      if (text) {
        rawReply = text;
        lastErr = null;
        break;
      }
      const finishReason = response.candidates?.[0]?.finishReason;
      console.warn(
        `AI chat model ${candidate.model} (${candidate.apiVersion}, ${candidate.thinkingLevel ?? 'default'}) returned empty text (finishReason=${String(finishReason ?? 'unknown')})`,
      );
      lastErr = new Error('Gemini returned an empty response');
    } catch (err) {
      if (isTransientOrFallbackGeminiError(err) && idx < candidates.length - 1) {
        console.warn(
          `AI chat model ${candidate.model} (${candidate.apiVersion}) failed, trying fallback:`,
          err instanceof Error ? err.message : err,
        );
        lastErr = err;
        continue;
      }
      throw err;
    }
  }

  if (lastErr && !rawReply) {
    throw lastErr;
  }
  if (!rawReply) {
    throw new Error('Gemini returned an empty response');
  }

  return rawReply.slice(0, 1800);
}
