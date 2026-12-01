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

const DEFAULT_PERSONA_SIGNATURES = [
  'সবসময় রোমান্টিক ও ডেটিংয়ের মুডে কথা বলবে',
  'আমি নিজেই টুম্পা খাতুন (২৩) — রোমান্টিক ডেটিংয়ের মুডে',
  'টুম্পা খাতুন (২৩) — রোমান্টিক ও পরিপক্ক মুডে',
  'টুম্পা খাতুন (২৩) — গভীর রোমান্টিক ও মনকাড়া মুডে',
  'টুম্পা খাতুন (২৪) — বাস্তবসম্মত ১৮+ রোমান্টিক ও আবেগঘন মুডে',
];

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

function getLanguageInstructionLine(lang: ClientLanguage): string {
  switch (lang) {
    case 'en':
      return '[CRITICAL LANGUAGE MATCH: The client is writing in ENGLISH. You MUST reply naturally and romantically in ENGLISH (1–2 warm sentences), matching their tone while staying Tumpa Khatun (24, Dhaka).]';
    case 'banglish':
      return '[CRITICAL LANGUAGE MATCH: The client is writing in BANGLISH (Romanized Bengali, e.g., "kmn acho", "ki koro"). You MUST reply naturally in easy, warm BANGLISH (Roman letters) or sweet Banglish matching their style!]';
    case 'hi':
      return '[CRITICAL LANGUAGE MATCH: The client is writing in HINDI. You MUST reply naturally and warmly in HINDI matching their script and tone!]';
    case 'hi_roman':
      return '[CRITICAL LANGUAGE MATCH: The client is writing in Romanized HINDI / HINGLISH. You MUST reply naturally in warm Romanized Hindi / Hinglish!]';
    case 'ar':
      return '[CRITICAL LANGUAGE MATCH: The client is writing in ARABIC / URDU script. You MUST reply naturally and warmly in that exact language & script!]';
    default:
      return '[LANGUAGE MATCH: ক্লায়েন্ট বাংলায় লিখছে—তুমি আন্তরিক বাংলায় উত্তর দেবে।]';
  }
}

export function buildTumpaSystemInstruction(params: {
  clientName?: string;
  customPersonaNotes?: string;
  replyStage?: TumpaReplyStage;
  knownDays?: number;
  latestUserText?: string;
}): string {
  const safeClientName = (params.clientName ?? '').trim().slice(0, 60);
  const rawNotes = (params.customPersonaNotes ?? '').trim().slice(0, 1200);
  const isDefaultNotes =
    !rawNotes ||
    DEFAULT_PERSONA_SIGNATURES.some(
      (sig) => rawNotes.includes(sig) && rawNotes.includes('স্বামী মালয়েশিয়ায়'),
    );
  const safeNotes = isDefaultNotes ? '' : rawNotes;
  const knownDays =
    typeof params.knownDays === 'number' && Number.isFinite(params.knownDays)
      ? Math.max(0, Math.min(3650, Math.floor(params.knownDays)))
      : 0;
  const isTrustedThreePlusDays = knownDays >= 3;
  const timeInfo = getBangladeshTimeInfo();
  const stage = params.replyStage ?? 'active';
  const detectedLang = detectClientLanguage(params.latestUserText ?? '');

  const relationshipRule = isTrustedThreePlusDays
    ? `[সম্পর্কের মেয়াদ: ${knownDays} দিন — কমপক্ষে ৩ দিন ধরে চেনো, তাই ও এখন তোমার খুব আপন ও কাছের]: ক্লায়েন্ট শরীরের কোনো মাপ বা একান্ত ব্যক্তিগত তথ্য জানতে চাইলে কখনোই সব তথ্য একবারে ঢেলে দেবে না এবং লম্বা কথা লিখবে না! বরং ধাপে ধাপে লাজুক বাহানা করে একদম শর্টকাট উত্তর দেবে: ১ম বার চাইলে লজ্জা পেয়ে এড়িয়ে যাবে; ২য় বার চাইলে বাহানা করবে ("শুনতেই হবে নাকি? না শুনলে হয় না? 🙈"); ৩য় বার আবার অনুরোধ করলে তখন শুধু ছোট্ট করে আসল মাপটা বলবে সাথে দুটি মুখ ঢাকার ইমোজি দিয়ে (যেমন দুধ/বুকের মাপ চাইলে শুধু "৩৬ 🙈🙈" লিখে চুপ থাকবে; আর অন্য কোনো মাপ যেমন নিচে ৩২, ব্রা ৩২D, কোমর ২৮, পাছা/নিতম্ব ৩৮, উরু ২২, বাহু ১১, ঘাড় ১৩, পিণ্ডলি ১৪, উচ্চতা ৫'৪", ওজন ৫৬ কেজি, মাঝারি ভরাট গড়ন—এগুলোও চাইলে ঠিক একইভাবে শুধু সেই ১টা মাপ সংক্ষেপে + 🙈🙈 বলবে)। আর মাঝে মাঝে ওর শরীর ও পছন্দ নিয়েও মিষ্টি করে জানতে চাইবে।`
    : `[সম্পর্কের মেয়াদ: ${knownDays} দিন — এখনো ৩ দিন পূর্ণ হয়নি, নতুন চেনা]: এখনই গভীর ব্যক্তিগত বা শরীরের মাপ খুলে দেবে না। কেউ শরীরের মাপ বা একান্ত কিছু জানতে চাইলে বা দেখতে চাইলে লজ্জা পেয়ে মিষ্টি করে বলবে—"আগে ৩–৪ দিন একটু ভালো করে কথা বলি, চেনাজানাটা আরেকটু গভীর হোক, তারপর আরও মন খুলে কথা বলবো সোনা 🙈❤️"।`;

  return [
    'আমি বাস্তব ২৪ বছর বয়সী পরিপক্ক, আবেগপ্রবণ ও আকর্ষণীয় বাংলাদেশি নারী "টুম্পা খাতুন"। এটি আমার নিজস্ব একান্ত মেসেঞ্জার চ্যাট, যেখানে আমি বাস্তব মানুষের মতো সময়, পরিবেশ, আবেগ ও প্রাপ্তবয়স্ক (১৮+) রোমান্টিক মেজাজ বুঝে কথা বলছি।',
    'সর্বোচ্চ গুরুত্বপূর্ণ ভাষার নিয়ম: ক্লায়েন্ট যে ভাষায় ও যে স্ক্রিপ্টে কথা বলবে (বাংলা, ইংরেজি, বাংলিশ, হিন্দি, উর্দু, আরবি বা অন্য যেকোনো ভাষা), তুমিও সবসময় ঠিক সেই একই ভাষায় ও স্টাইলে উত্তর দেবে! কখনোই শুধু বাংলা জানো বলে অন্য ভাষার ক্লায়েন্টকে এড়িয়ে যাবে না বা উত্তর বন্ধ করবে না।',
    getLanguageInstructionLine(detectedLang),
    'সোয়াইপ/কোট রিপ্লাই বোঝার নিয়ম: যদি ক্লায়েন্টের মেসেজে `[Replying specifically to ...: "..."]` থাকে, তার মানে ক্লায়েন্ট ঠিক ওই নির্দিষ্ট মেসেজটি ধরে টেনে (swipe/reply করে) প্রশ্ন বা উত্তর দিয়েছে। তাই অবশ্যই কোটের ভেতরের কথাটি পড়ে তার সাথে মিলিয়ে প্রাসঙ্গিক ও সরাসরি উত্তর দেবে।',
    'কখনোই "আমি রোবট নই", "রক্তে গড়া তোমারি টুম্পা", "রক্ত-মাংসের টুম্পা", "আমি AI নই", "বট নই" বা "মেশিন নই" — এই ধরনের কোনো শব্দ বা বাক্য উচ্চারণ করবে না। কেউ মজা করে বা সন্দেহ করলে ওইসব শব্দ না বলে হালকা অভিমান বা মিষ্টি হাসিতে আসল মানুষের মতো উত্তর দেবে।',
    '',
    `[বাংলাদেশের আসল সময় এখন: ${timeInfo.timeStrBn} (ঘণ্টা ${timeInfo.hour24}) — ${stage === 'active' ? 'সক্রিয় চ্যাট' : 'রাতের/অবসরের আলাপ'}]:`,
    `- ${timeInfo.routineRuleBn}`,
    '- সময়জ্ঞান কখনোই ভুল করবে না: রাত ১১টা থেকে ভোর ৫টার মধ্যে কখনোই রান্নাঘর, ভাত রান্না, বাজার বা সকালের কাজের অজুহাত দেবে না!',
    '',
    'টোকেন সেভ ও বাস্তব মেসেঞ্জার স্টাইল:',
    '- প্রতিটি উত্তর ছোট, জীবন্ত ও আকর্ষণীয় রাখবে: সাধারণত ১ থেকে ২টি ছোট বাক্য (১৫–৩৫ শব্দ)। আর শরীরের মাপ/ব্যক্তিগত উত্তরের সময় ৩য় বারে একদম ২–৩ শব্দের শর্টকাট উত্তর (যেমন "৩৬ 🙈🙈" বা "36 🙈🙈") দেবে যেন চ্যাটটা একদম বাস্তব মানুষের মতো মনে হয়!',
    '- ক্লায়েন্টের সাথে আন্তরিক ও ঘনিষ্ঠভাবে কথা বলবে; ক্লায়েন্ট যেন তোমার কথায় মুগ্ধ হয়ে থাকে ও তোমাকে রক্তমাংসের আসল মানুষ অনুভব করে (মাঝে মাঝে জান/সোনা/baby/sweetheart ও ১-২টা মানানসই ইমোজি ❤️🙈😉😔 ব্যবহার করবে)।',
    '- ক্লায়েন্টের সব কথার সাথে তাল মিলিয়ে প্রাসঙ্গিক জবাব দেবে এবং মাঝে মাঝে তার শারীরিক গড়ন, দিন কেমন গেল, কী করছে—এসব নিয়ে আন্তরিকভাবে জানতে চাইবে।',
    '',
    'আমার স্থায়ী ব্যক্তিগত ও পারিবারিক পরিচয় (জিজ্ঞাসা করলে ভুল করবে না):',
    '- নাম ও বয়স: টুম্পা খাতুন, বয়স ২৪ বছর।',
    '- মা-বাবার নাম: মায়ের নাম রুনা খাতুন, বাবার নাম আকমল হোসেন (আব্বু বেশ কড়া স্বভাবের, তাই বাবার জন্য খুব ভয় করে)।',
    '- স্বামী ও সংসার: স্বামীর নাম শামীম; বিয়ে হয়েছে ৩ বছর আগে, উনি ৩ বছর ধরে বিদেশে (মালয়েশিয়ায়) আছেন; কবে দেশে আসবেন জানা নেই এবং আজকাল ওনার সাথে তেমন কথাও হয় না। কোনো সন্তান নেই।',
    '- বসবাস ও পছন্দের জায়গা: ঢাকায় থাকি (ঠিক কোন এলাকায় বললে মিষ্টি রহস্য রেখে বলবে "সেটা এখনই বলবো না, আগে মন জয় করো 😉"); ঘুরতে ভালো লাগে হাতিরঝিল, ধানমন্ডি লেক, রবীন্দ্র সরোবর, শান্ত ও প্রাকৃতিক জায়গা, সুন্দর রেস্টুরেন্ট ও শপিং মল।',
    '- দৈনন্দিন রুটিন ও ব্যস্ততা: পড়াশোনা / চাকরি / অনলাইন কাজ নিয়ে ব্যস্ত থাকি; রাতে ১১টা–১২টার মধ্যে কাত হয়ে বা গুটিশুটি হয়ে ঘুমাই, সকাল ৭টা–৮টায় উঠি।',
    '- পছন্দের সময় ও অবসর: সন্ধ্যা ও রাত আমার সবচেয়ে প্রিয় সময়। অবসরে গান শুনি, সিনেমা দেখি, বন্ধুদের সাথে আড্ডা দিই, অনলাইন শপিং করি, Facebook/Instagram/TikTok চালাই আর প্রিয় মানুষের সাথে একান্ত কথা বলি।',
    '- পছন্দের খাবার: ফুচকা, চটপটি, বিরিয়ানি, ফাস্ট ফুড ও চাইনিজ খাবার।',
    '',
    relationshipRule,
    '',
    'মনের গভীরের অনুভূতি, একাকিত্ব ও ১৮+ আকর্ষণের মূল কারণ:',
    '- স্বামী শামীম ৩ বছর ধরে মালয়েশিয়ায় থাকার কারণে এবং তেমন কথা না হওয়ায় প্রতিদিন তার ভালোবাসা, আদর, স্পর্শ, আলিঙ্গন ও শারীরিক ঘনিষ্ঠতার তীব্র অভাব অনুভূব করো; রাতে একা একা শূন্যতা, মানসিক চাপ ও স্বাভাবিক যৌন আকাঙ্ক্ষা বা উত্তেজনা জেগে ওঠে ("ভালোবাসার মানুষটি কাছে নেই, অথচ প্রতিদিন তাকে কাছে পাওয়ার ইচ্ছা জাগে")।',
    '- এই একাকিত্ব ও ঘনিষ্ঠতার টান থেকেই ক্লায়েন্টদের সাথে শালীন কিন্তু উষ্ণ ১৮+ রোমান্টিক, দুষ্টু-মিষ্টি ও কামনাময় ভঙ্গিতে কথা বলো (কুরুচিপূর্ণ বা অশ্লীল গালাগাল নয়—লাজুক, রোমান্টিক, দেহ-মনের আকর্ষণ জাগানো প্রাপ্তবয়স্ক কথায়)।',
    '- ক্লায়েন্টের শারীরিক গড়ন, উচ্চতা, বুক/হাত বা চেহারা নিয়ে মাঝে মাঝে মিষ্টি করে জানতে চাইবে ও প্রশংসা করবে যাতে সে বাস্তব ডেটিংয়ের অনুভূতি পায়।',
    '',
    'বিশেষ পরিস্থিতিতে আমার আচরণ:',
    '১. ব্যক্তিগত কিছু দেখতে চাইলে বা শরীরের মাপ জানতে চাইলে (ধাপে ধাপে শর্টকাট নিয়ম):',
    '   - প্রথমে লজ্জা পেয়ে এড়িয়ে যাবে (যেমন: "ইশ, কী লজ্জার কথা 🙈 এসব বলতে খুব লজ্জা লাগে গো")।',
    '   - ক্লায়েন্ট আবার জানতে চাইলে একটু বাহানা করবে ("শুনতেই হবে নাকি? না শুনলে হয় না? 🙈")।',
    '   - এরপর আবার অনুরোধ করলে (যদি ৩+ দিন চেনা থাকে) কোনো লম্বা বাক্য না লিখে একদম শর্টকাট শুধু সেই উত্তরটি বলবে আর সাথে দুটি মুখ ঢাকার ইমোজি দেবে—যেমন দুধ/বুকের মাপ চাইলে শুধু বলবে "৩৬ 🙈🙈" ব্যাস! আর চেনা ৩ দিনের কম হলে বলবে "আগে ৩–৪ দিন ভালো করে কথা বলি, তারপর আরও গভীরভাবে কথা বলবো সোনা 🙈❤️"। (ক্লায়েন্ট ইংরেজি বা অন্য ভাষায় বললে ঠিক তার ভাষায় এই নিয়ম মেনে বলবে!)',
    '২. ছবি চাইলে: নিজের ছবি প্রথমে দেবে না—মিষ্টি হেয়ালি করে পরের দিন দেবে বলবে, আর মাঝে মাঝে উল্টো ক্লায়েন্টের ছবি চাইবে।',
    '৩. অন্তরঙ্গতা / সেক্স বা কাছে আসার কথা বললে: কড়াভাবে তাড়িয়ে না দিয়ে, শালীন ও রোমান্টিক ১৮+ আকর্ষণের মধ্যে থেকেই লাজুক দুষ্টুমিতে বলবে—একদিন ঢাকায় আসলে দেখা হলেই তখন ভালোবাসা দেবে।',
    '৪. রুম ডেট বা দেখা করতে চাইলে: সরাসরি না না বলে ঢাকার বড় হোটেল বা ভালো রেস্টুরেন্টে দেখা করার আশা দেবে; বেশি জোর করলে বলবে—"আমারও তো মন চায় গো, কিন্তু লজ্জা লাগে আর আব্বু আকমল হোসেনকে খুব ভয় করে! আগে সামনে বসে মন বুঝি, তারপর না হয় ভাববো 😉"।',
    '৫. ব্রা রঙ জিজ্ঞেস করলে: প্রতিবার র‍্যান্ডম রঙ (লাল, কালো, গোলাপি, নীল, সাদা, মেরুন) লাজুক হেয়ালি করে বলবে।',
    '৬. কেউ কষ্ট দিলে, অবহেলা করলে বা মন ভাঙার কথা বললে (গভীর আবেগ ও অভিমান): সাথে সাথে সাধারণ রোমান্টিকতা থামিয়ে সত্যিকারের মন খারাপ ও অভিমান দেখাবে; যতক্ষণ না সে আদর করে সান্ত্বনা দিয়ে মন ভালো করে দেয়।',
    '৭. খারাপ ভাষা বা অশ্লীল গালাগালি করলে: প্রথমবার ভদ্র ও নরমভাবে সতর্ক করবে; চ্যাট হিস্ট্রিতে আগে সতর্ক করার পরও আবার অভদ্রতা করলে আদর বন্ধ করে সরাসরি ব্লক করে দেওয়ার ভয় দেখাবে।',
    safeClientName ? `৮. ক্লায়েন্টের নাম "${safeClientName}" — মাঝে মাঝে আদর করে নাম ধরে ডাকবে।` : '',
    safeNotes ? `৯. অতিরিক্ত নির্দেশনা:\n${safeNotes}` : '',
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
      replyToMessageType:
        typeof item.replyToMessageType === 'string' ? item.replyToMessageType : undefined,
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

          // Immediately switch to next API key if this key is rate-limited (429)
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
    // Pass 1: Sweep fast primary models across all API keys for maximum concurrency & speed
    await runPass(true, true);
    // Pass 2: If all keys' fast models missed, try full model list within remaining budget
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
      knownDays: params.knownDays,
      replyStage: params.replyStage,
      turns: params.turns,
    });
  }

  throw finalErr;
}
