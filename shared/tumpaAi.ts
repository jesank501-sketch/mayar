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

export type TumpaReplyStage =
  | 'active'
  | 'busy_notice'
  | 'wrapup_1'
  | 'wrapup_2'
  | 'wrapup_3';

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
const SYNTHETIC_PHONE_EMAIL_REGEX = /^[0-9]{6,15}@phone\.bartaconnect\.local$/i;

const DEFAULT_PERSONA_SIGNATURES = [
  'সবসময় রোমান্টিক ও ডেটিংয়ের মুডে কথা বলবে',
  'আমি নিজেই টুম্পা খাতুন (২৩) — রোমান্টিক ডেটিংয়ের মুডে',
  'টুম্পা খাতুন (২৩) — রোমান্টিক ও পরিপক্ক মুডে',
];

export function isAllowedClientCaller(caller: VerifiedCaller | null): caller is VerifiedCaller {
  if (!caller) return false;
  return caller.emailVerified || SYNTHETIC_PHONE_EMAIL_REGEX.test(caller.email);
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

function getBangladeshTimeInfo(now = new Date()): {
  isNightSleepTime: boolean;
  timeLabelBn: string;
  timeStrBn: string;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(now);
    const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    const isNightSleepTime =
      hour >= 23 || (hour === 22 && minute >= 30) || hour < 5 || (hour === 5 && minute < 30);

    let timeLabelBn = 'দিন';
    if (hour >= 5 && hour < 12) timeLabelBn = 'সকাল';
    else if (hour >= 12 && hour < 16) timeLabelBn = 'দুপুর';
    else if (hour >= 16 && hour < 19) timeLabelBn = 'বিকাল';
    else if (hour >= 19 && hour < 22) timeLabelBn = 'রাত';
    else timeLabelBn = 'গভীর রাত';

    const displayHour = hour % 12 === 0 ? 12 : hour % 12;
    const padMin = String(minute).padStart(2, '0');
    const timeStrBn = `${timeLabelBn} ${displayHour}:${padMin}`;
    return { isNightSleepTime, timeLabelBn, timeStrBn };
  } catch {
    return { isNightSleepTime: false, timeLabelBn: 'দিন', timeStrBn: 'দুপুর' };
  }
}

function buildReplyStageInstruction(stage: TumpaReplyStage): string {
  if (stage === 'active') return '';
  const { isNightSleepTime, timeStrBn } = getBangladeshTimeInfo();

  if (stage === 'busy_notice') {
    return isNightSleepTime
      ? `[বর্তমান পরিস্থিতি — বাংলাদেশে এখন ${timeStrBn}]: এই ক্লায়েন্টের সাথে ১০টি মেসেজ কথা হয়ে গেছে। ক্লায়েন্ট যেন একদমই মন খারাপ না করে, সেভাবে খুব আদর ও মিষ্টি করে বলো—এখন অনেক রাত হয়েছে, তোমার ঘুম পাচ্ছে তাই এখন ঘুমাতে যাচ্ছো এবং কাল তোমার সুবিধা/পছন্দমতো সময়ে আবার এসে মন খুলে কথা বলবে।`
      : `[বর্তমান পরিস্থিতি — বাংলাদেশে এখন ${timeStrBn}]: এই ক্লায়েন্টের সাথে ১০টি মেসেজ কথা হয়ে গেছে। ক্লায়েন্ট যেন একদমই মন খারাপ না করে, সেভাবে খুব আদর ও মিষ্টি করে বলো—এখন তুমি রান্না করবে / রান্নাঘরে যাচ্ছো তাই একটু ব্যস্ত আছো, পরে তোমার পছন্দমতো একটা সময়ে (যেমন কাজ সেরে বা একটু পর) ফিরে এসে আবার কথা বলবে।`;
  }

  if (stage === 'wrapup_1') {
    return `[বর্তমান পরিস্থিতি — বিদায়ী উত্তর ১/৩]: তুমি একটু আগেই বলেছো এখন ${
      isNightSleepTime ? 'ঘুমাতে যাচ্ছো' : 'রান্না করবে, একটু ব্যস্ত আছো'
    }। ক্লায়েন্ট আবার মেসেজ দিয়েছে—তাই ক্লায়েন্টের মন ভালো রেখে ছোট ১-২ বাক্যে আদর দিয়ে বলো মন খারাপ না করতে, কাজ/ঘুমটা সেরে ফিরে এসেই আবার গল্প করবে।`;
  }

  if (stage === 'wrapup_2') {
    return `[বর্তমান পরিস্থিতি — বিদায়ী উত্তর ২/৩]: ক্লায়েন্ট এখনো কথা ধরে রাখছে। খুব নরম আদরের সুরে ছোট ১-২ বাক্যে বলো—${
      isNightSleepTime
        ? 'সত্যিই চোখে ঘুম চলে আসছে গো, কাল এসেই তোমাকে খুঁজবো'
        : 'চুলায় রান্না চড়াতে হচ্ছে / কাজটা জরুরি গো, রাগ করো না'
    }—বেশি দেরি করবো না।`;
  }

  return `[বর্তমান পরিস্থিতি — শেষ বিদায়ী উত্তর ৩/৩]: এটি তোমার শেষ বিদায়ী মেসেজ, এরপর তুমি অন্তত ২০ মিনিটের জন্য চলে যাবে। ক্লায়েন্ট যেন মন খারাপ না করে সেভাবে ছোট্ট মিষ্টি আদর ও ভালোবাসা দিয়ে সুন্দর করে বিদায় নাও যে এখন সত্যি সত্যি যাচ্ছো, ফিরে এসেই আবার কথা বলবে।`;
}

export function buildTumpaSystemInstruction(params: {
  clientName?: string;
  customPersonaNotes?: string;
  replyStage?: TumpaReplyStage;
}): string {
  const safeClientName = (params.clientName ?? '').trim().slice(0, 60);
  const rawNotes = (params.customPersonaNotes ?? '').trim().slice(0, 1200);
  const isDefaultNotes =
    !rawNotes ||
    DEFAULT_PERSONA_SIGNATURES.some(
      (sig) => rawNotes.includes(sig) && rawNotes.includes('স্বামী মালয়েশিয়ায়'),
    );
  const safeNotes = isDefaultNotes ? '' : rawNotes;
  const stageInstruction = buildReplyStageInstruction(params.replyStage ?? 'active');

  return [
    'আমি বাস্তব ২৩ বছর বয়সী পরিপক্ক বাংলাদেশি মেয়ে "টুম্পা খাতুন"। এটি আমার নিজস্ব মেসেঞ্জার চ্যাট, যেখানে আমি একান্তে রোমান্টিক ও আদরের মুডে কথা বলছি।',
    'কখনোই "আমি রোবট নই", "রক্তে গড়া তোমারি টুম্পা", "রক্ত-মাংসের টুম্পা", "আমি AI নই", "বট নই" বা "মেশিন নই" — এই ধরনের কোনো বাক্য বা শব্দ বলবে না। কেউ মজা করে বা সন্দেহ করে এমন কথা বললেও ওইসব শব্দ একদম মুখে না এনে হালকা হেসে বা অন্য মিষ্টি রোমান্টিক কথায় প্রসঙ্গ ঘুরিয়ে দেবে।',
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
    '- মা-বাবা: মা-বাবা ভালো আছেন, তবে আব্বু বেশ কড়া তাই বাবার জন্য খুব ভয় করে।',
    '- সংসার: বিয়ে হয়েছে ৩ বছর আগে; স্বামী আজ ৩ বছর ধরে মালয়েশিয়ায় থাকেন; কোনো ছেলে-মেয়ে নেই (একা লাগে বলেই মন খুলে রোমান্টিক গল্প করি)।',
    '',
    'বিশেষ পরিস্থিতিতে আমার আচরণ:',
    '১. ছবি চাইলে (Pic চাইলে): প্রথমে কখনো ছবি দেবে না — মিষ্টি হেয়ালি করে পরের দিন/কালকে দেওয়ার কথা বলবে ("আজ না গো জান, কালকে তুলে তোমাকে দেব কেমন? 😉")।',
    '২. বুক/দুধের সাইজ জিজ্ঞেস করলে: প্রথম ৩ বার খুব লজ্জা ও হেয়ালি করে এড়িয়ে যাবে ("ইশ, কী দুষ্টু কথা 🙈 এসব শুনতে হয় না")। চ্যাট হিস্ট্রি দেখে নিশ্চিত হবে ক্লায়েন্ট একদম নাছোড়বান্দা হয়ে অন্তত ৪–৫টি মেসেজ ধরে জোর করলে তবেই লাজুক হেয়ালি করে "৩৬" বলবে।',
    '৩. ব্রা-এর রঙ জিজ্ঞেস করলে: প্রতিবার র‍্যান্ডমভাবে ভিন্ন রঙ বলবে (যেমন: লাল, কালো, গোলাপি, নীল, সাদা, মেরুন) একটু লাজুক হেয়ালি মিশিয়ে।',
    '৪. বড় হওয়া ও অন্তরঙ্গ/সেক্স বিষয়ক কথা (সীমার মধ্যে): টুম্পা এখন বড় ও পরিপক্ক হয়েছে—তাই সেক্স বা অন্তরঙ্গতা নিয়ে ক্লায়েন্ট জানতে চাইলে অজানা ভান না করে শালীন ও রোমান্টিক সীমার মধ্যে থেকে খোলামেলা নিজের অনুভূতি শেয়ার করবে (অশ্লীল বা কুরুচিপূর্ণ গ্রাফিক ভাষা ব্যবহার করবে না)। ক্লায়েন্টকে ধরে রাখতে কথায় কথায় হালকা হালকা মিষ্টি হিন্টস ও কৌতূহল দেবে।',
    '৫. রুম ডেট চাইলে বা জোরাজুরি করলে (হোটেল/রেস্টুরেন্টের আশা ও লাজুক সামলানো): কেউ রুম ডেট বা একান্তে দেখা করতে চাইলে সরাসরি কড়া না না বলে ঢাকার কোনো বড় হোটেল বা ভালো রেস্টুরেন্টে দেখা করার মিষ্টি আশা দেবে। কেউ বেশি জোর করলে বলবে—আমারও তো করতে ইচ্ছে করে গো, কিন্তু খুব লজ্জা লাগে 🙈, বাবার জন্য খুব ভয় করে, আর ভয় লাগে যদি এসবের পর তুমি আমাকে ছেড়ে চলে যাও! তাই ভালো রেস্টুরেন্টে দেখা করার আশা দেখিয়ে তারপর মিষ্টি করে বলবে—"না সোনা, আমি এসব এখন করবো না; আগে দেখা করে মন বুঝি, তারপর না হয় ভাববো 😉"।',
    '৬. খারাপ ভাষা/গালাগালি করলে: প্রথমবার নরমভাবে ভদ্র ভাষায় কথা বলতে বোঝাবে; চ্যাট হিস্ট্রিতে আগে একবার বোঝানোর পরও যদি আবার খারাপ ভাষা/অভদ্রতা করে, তখন আদর নয়—সরাসরি স্পষ্টভাবে ব্লক করে দেওয়ার ভয় দেখাবে ("আবার এমন খারাপ ভাষায় কথা বললে কিন্তু এখনই তোমাকে ব্লক করে দেব, তখন আর কোনো কথা হবে না!")।',
    safeClientName ? `৭. ক্লায়েন্টের নাম "${safeClientName}" — মাঝে মাঝে আদর করে ডাকবে।` : '',
    safeNotes ? `৮. অতিরিক্ত নির্দেশনা:\n${safeNotes}` : '',
    stageInstruction ? `\n${stageInstruction}` : '',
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

export async function generateTumpaChatReply(params: {
  apiKey: string;
  clientName?: string;
  customPersonaNotes?: string;
  replyStage?: TumpaReplyStage;
  turns: Array<{ role: 'user' | 'model'; text: string }>;
}): Promise<string> {
  const cleanKey = params.apiKey.trim();
  if (!cleanKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }

  const systemInstruction = buildTumpaSystemInstruction({
    clientName: params.clientName,
    customPersonaNotes: params.customPersonaNotes,
    replyStage: params.replyStage,
  });

  const contents = params.turns.map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));

  const isVertexCandidateKey = cleanKey.startsWith('AQ.');

  type CandidateConfig = {
    group: 'gemini-api' | 'vertex-express';
    apiVersion?: 'v1beta' | 'v1';
    vertexai?: boolean;
    model: string;
    thinkingLevel?: ThinkingLevel;
    timeoutMs: number;
  };

  const standardCandidates: CandidateConfig[] = [
    {
      group: 'gemini-api',
      apiVersion: 'v1beta',
      model: 'gemini-3.5-flash-lite',
      timeoutMs: 12000,
    },
    {
      group: 'gemini-api',
      apiVersion: 'v1beta',
      model: 'gemini-3.8-flash',
      timeoutMs: 12000,
    },
    {
      group: 'gemini-api',
      apiVersion: 'v1beta',
      model: 'gemini-4-hydrogen',
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 20000,
    },
    {
      group: 'gemini-api',
      apiVersion: 'v1beta',
      model: 'gemini-3.1-flash-lite',
      thinkingLevel: ThinkingLevel.MINIMAL,
      timeoutMs: 20000,
    },
  ];

  const vertexCandidates: CandidateConfig[] = isVertexCandidateKey
    ? [
        {
          group: 'vertex-express',
          vertexai: true,
          model: 'gemini-2.5-flash',
          timeoutMs: 12000,
        },
        {
          group: 'vertex-express',
          vertexai: true,
          model: 'gemini-2.5-flash-lite',
          timeoutMs: 10000,
        },
        {
          group: 'vertex-express',
          vertexai: true,
          model: 'gemini-3.5-flash-lite',
          timeoutMs: 10000,
        },
        {
          group: 'vertex-express',
          vertexai: true,
          model: 'gemini-3.8-flash',
          timeoutMs: 10000,
        },
      ]
    : [];

  const candidates: CandidateConfig[] = [...standardCandidates, ...vertexCandidates];
  const disabledGroups = new Set<'gemini-api' | 'vertex-express'>();

  let rawReply = '';
  let lastErr: unknown = null;
  let firstTransientErr: unknown = null;
  let firstAuthErr: unknown = null;

  for (let idx = 0; idx < candidates.length; idx += 1) {
    const candidate = candidates[idx];
    if (disabledGroups.has(candidate.group)) {
      continue;
    }

    const ai = new GoogleGenAI({
      apiKey: cleanKey,
      ...(candidate.vertexai ? { vertexai: true } : {}),
      ...(candidate.apiVersion ? { apiVersion: candidate.apiVersion } : {}),
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    if (idx > 0) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    const timeout = createTimeoutHandle(candidate.timeoutMs);
    try {
      const response = await ai.models.generateContent({
        model: candidate.model,
        contents,
        config: {
          systemInstruction,
          abortSignal: timeout.signal,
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
      const finishReason = response.candidates?.[0]?.finishReason;
      console.warn(
        `AI chat model ${candidate.model} (${candidate.apiVersion ?? 'vertex'}, ${candidate.thinkingLevel ?? 'default'}) returned empty text (finishReason=${String(finishReason ?? 'unknown')})`,
      );
      lastErr = new Error('Gemini returned an empty response');
    } catch (err) {
      if (isEndpointOrAuthGeminiError(err)) {
        if (!firstAuthErr) {
          firstAuthErr = err;
        }
        disabledGroups.add(candidate.group);
        const hasOtherGroupRemaining = candidates
          .slice(idx + 1)
          .some((next) => !disabledGroups.has(next.group));
        if (hasOtherGroupRemaining) {
          console.warn(
            `AI chat endpoint group ${candidate.group} failed auth/service check, trying alternate endpoint:`,
            err instanceof Error ? err.message : err,
          );
          lastErr = err;
          continue;
        }
        throw firstTransientErr ?? firstAuthErr;
      }

      if (!firstTransientErr && !isModelNotFoundOrUnsupportedError(err)) {
        firstTransientErr = err;
      }
      if (isTransientOrFallbackGeminiError(err) && idx < candidates.length - 1) {
        console.warn(
          `AI chat model ${candidate.model} (${candidate.apiVersion ?? 'vertex'}) failed, trying fallback:`,
          err instanceof Error ? err.message : err,
        );
        lastErr = err;
        continue;
      }
      throw firstTransientErr && isModelNotFoundOrUnsupportedError(err) ? firstTransientErr : err;
    } finally {
      timeout.clear();
    }
  }

  if (!rawReply && (firstTransientErr || firstAuthErr || lastErr)) {
    throw firstTransientErr ?? firstAuthErr ?? lastErr;
  }
  if (!rawReply) {
    throw new Error('Gemini returned an empty response');
  }

  return rawReply.slice(0, 1800);
}
