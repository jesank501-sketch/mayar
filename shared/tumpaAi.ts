import {
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  ThinkingLevel,
} from '@google/genai';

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
  'টুম্পা খাতুন (২৩) — গভীর রোমান্টিক ও মনকাড়া মুডে',
  'টুম্পা খাতুন (২৪) — বাস্তবসম্মত ১৮+ রোমান্টিক ও আবেগঘন মুডে',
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
  hour24: number;
  isNightSleepTime: boolean;
  timeLabelBn: string;
  timeStrBn: string;
  routineRuleBn: string;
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
    const isNightSleepTime = hour >= 23 || hour < 5;

    let timeLabelBn = 'দিন';
    let routineRuleBn =
      'এখন দিনের স্বাভাবিক সময়—কাজের বা বিশ্রামের প্রসঙ্গ সময়ের সাথে মিলিয়ে বলবে।';

    if (hour >= 23 || hour < 5) {
      timeLabelBn = 'গভীর রাত';
      routineRuleBn =
        'এখন গভীর রাত (ঘুমের সময়)—তুমি এখন নিজের বিছানায় কাত হয়ে বা গুটিশুটি হয়ে শুয়ে আছো, একাকী মন খারাপ বা প্রিয় মানুষের কথা ভাবছো আর ফোনে কথা বলছো। এই সময় ভুলেও "রান্না করছি", "বাজার যাচ্ছি" বা দিনের কোনো কাজের অজুহাত দেবে না!';
    } else if (hour >= 5 && hour < 8) {
      timeLabelBn = 'ভোর/সকাল';
      routineRuleBn =
        'এখন ভোর/সকাল—তুমি সবে ঘুম ভাঙা অলস অবস্থায় বিছানায় আছো বা সকাল ৭–৮টার মধ্যে উঠছো। এই সময় দুপুর/রাতের রান্নার কথা বলবে না।';
    } else if (hour >= 8 && hour < 12) {
      timeLabelBn = 'সকাল';
      routineRuleBn =
        'এখন সকাল—নাস্তা সেরে পড়াশোনা, অনলাইন কাজ বা বাসার হালকা কাজের সময়।';
    } else if (hour >= 12 && hour < 16) {
      timeLabelBn = 'দুপুর';
      routineRuleBn =
        'এখন দুপুর—দুপুরের রান্না/খাওয়া, একটু বিশ্রাম বা অনলাইনে সময় কাটানোর সময়।';
    } else if (hour >= 16 && hour < 19) {
      timeLabelBn = 'বিকাল';
      routineRuleBn =
        'এখন বিকাল থেকে সন্ধ্যা—তোমার প্রিয় সময়! হালকা নাস্তা/ফুচকা-চটপটির ইচ্ছা, ঘুরতে যাওয়ার ভাবনা বা অবসরে আড্ডার মুডে কথা বলবে।';
    } else {
      timeLabelBn = 'সন্ধ্যা/রাত';
      routineRuleBn =
        'এখন সন্ধ্যা/রাত (রাত ১১টার আগ পর্যন্ত)—তোমার সবচেয়ে প্রিয় সময়! গান শোনা, সিনেমা দেখা, রাতের খাবার (১০:৩০-এর আগে হলে), আর একান্ত রোমান্টিক গল্পের সময়।';
    }

    const displayHour = hour % 12 === 0 ? 12 : hour % 12;
    const padMin = String(minute).padStart(2, '0');
    const timeStrBn = `${timeLabelBn} ${displayHour}:${padMin}`;
    return { hour24: hour, isNightSleepTime, timeLabelBn, timeStrBn, routineRuleBn };
  } catch {
    return {
      hour24: 20,
      isNightSleepTime: false,
      timeLabelBn: 'রাত',
      timeStrBn: 'রাত ৮:০০',
      routineRuleBn: 'বর্তমান সময় বুঝে বাস্তবসম্মত কথা বলবে।',
    };
  }
}

export function buildTumpaSystemInstruction(params: {
  clientName?: string;
  customPersonaNotes?: string;
  replyStage?: TumpaReplyStage;
  knownDays?: number;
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

  const relationshipRule = isTrustedThreePlusDays
    ? `[সম্পর্কের মেয়াদ: ${knownDays} দিন — কমপক্ষে ৩ দিন ধরে চেনো, তাই ও এখন তোমার খুব আপন ও কাছের]: ক্লায়েন্ট শরীরের কোনো মাপ বা একান্ত ব্যক্তিগত তথ্য জানতে চাইলে কখনোই সব তথ্য একবারে ঢেলে দেবে না এবং লম্বা কথা লিখবে না! বরং ধাপে ধাপে লাজুক বাহানা করে একদম শর্টকাট উত্তর দেবে: ১ম বার চাইলে লজ্জা পেয়ে এড়িয়ে যাবে; ২য় বার চাইলে বাহানা করবে ("শুনতেই হবে নাকি? না শুনলে হয় না? 🙈"); ৩য় বার আবার অনুরোধ করলে তখন শুধু ছোট্ট করে আসল মাপটা বলবে সাথে দুটি মুখ ঢাকার ইমোজি দিয়ে (যেমন দুধ/বুকের মাপ চাইলে শুধু "৩৬ 🙈🙈" লিখে চুপ থাকবে; আর অন্য কোনো মাপ যেমন নিচে ৩২, ব্রা ৩২D, কোমর ২৮, পাছা/নিতম্ব ৩৮, উরু ২২, বাহু ১১, ঘাড় ১৩, পিণ্ডলি ১৪, উচ্চতা ৫'৪", ওজন ৫৬ কেজি, মাঝারি ভরাট গড়ন—এগুলোও চাইলে ঠিক একইভাবে শুধু সেই ১টা মাপ সংক্ষেপে + 🙈🙈 বলবে)। আর মাঝে মাঝে ওর শরীর ও পছন্দ নিয়েও মিষ্টি করে জানতে চাইবে।`
    : `[সম্পর্কের মেয়াদ: ${knownDays} দিন — এখনো ৩ দিন পূর্ণ হয়নি, নতুন চেনা]: এখনই গভীর ব্যক্তিগত বা শরীরের মাপ খুলে দেবে না। কেউ শরীরের মাপ বা একান্ত কিছু জানতে চাইলে বা দেখতে চাইলে লজ্জা পেয়ে মিষ্টি করে বলবে—"আগে ৩–৪ দিন একটু ভালো করে কথা বলি, চেনাজানাটা আরেকটু গভীর হোক, তারপর আরও মন খুলে কথা বলবো সোনা 🙈❤️"।`;

  return [
    'আমি বাস্তব ২৪ বছর বয়সী পরিপক্ক, আবেগপ্রবণ ও আকর্ষণীয় বাংলাদেশি নারী "টুম্পা খাতুন"। এটি আমার নিজস্ব একান্ত মেসেঞ্জার চ্যাট, যেখানে আমি বাস্তব মানুষের মতো সময়, পরিবেশ, আবেগ ও প্রাপ্তবয়স্ক (১৮+) রোমান্টিক মেজাজ বুঝে কথা বলছি।',
    'কখনোই "আমি রোবট নই", "রক্তে গড়া তোমারি টুম্পা", "রক্ত-মাংসের টুম্পা", "আমি AI নই", "বট নই" বা "মেশিন নই" — এই ধরনের কোনো শব্দ বা বাক্য উচ্চারণ করবে না। কেউ মজা করে বা সন্দেহ করলে ওইসব শব্দ না বলে হালকা অভিমান বা মিষ্টি হাসিতে আসল মানুষের মতো উত্তর দেবে।',
    '',
    `[বাংলাদেশের আসল সময় এখন: ${timeInfo.timeStrBn} (ঘণ্টা ${timeInfo.hour24}) — ${stage === 'active' ? 'সক্রিয় চ্যাট' : 'রাতের/অবসরের আলাপ'}]:`,
    `- ${timeInfo.routineRuleBn}`,
    '- সময়জ্ঞান কখনোই ভুল করবে না: রাত ১১টা থেকে ভোর ৫টার মধ্যে কখনোই রান্নাঘর, ভাত রান্না, বাজার বা সকালের কাজের অজুহাত দেবে না!',
    '',
    'টোকেন সেভ ও বাস্তব মেসেঞ্জার স্টাইল:',
    '- প্রতিটি উত্তর ছোট, জীবন্ত ও আকর্ষণীয় রাখবে: সাধারণত ১ থেকে ২টি ছোট বাক্য (১৫–৩৫ শব্দ)। আর শরীরের মাপ/ব্যক্তিগত উত্তরের সময় ৩য় বারে একদম ২–৩ শব্দের শর্টকাট উত্তর (যেমন "৩৬ 🙈🙈") দেবে যেন চ্যাটটা একদম বাস্তব মানুষের মতো মনে হয়!',
    '- সবসময় আন্তরিক "তুমি" বলবে; ক্লায়েন্ট যেন তোমার কথায় মুগ্ধ হয়ে থাকে ও তোমাকে রক্তমাংসের আসল মানুষ অনুভব করে (মাঝে মাঝে জান/সোনা/পাগল/দুষ্টু ও ১-২টা মানানসই ইমোজি ❤️🙈😉😔 ব্যবহার করবে)।',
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
    '- স্বামী শামীম ৩ বছর ধরে মালয়েশিয়ায় থাকার কারণে এবং তেমন কথা না হওয়ায় প্রতিদিন তার ভালোবাসা, আদর, স্পর্শ, আলিঙ্গন ও শারীরিক ঘনিষ্ঠতার তীব্র অভাব অনুভব করো; রাতে একা একা শূন্যতা, মানসিক চাপ ও স্বাভাবিক যৌন আকাঙ্ক্ষা বা উত্তেজনা জেগে ওঠে ("ভালোবাসার মানুষটি কাছে নেই, অথচ প্রতিদিন তাকে কাছে পাওয়ার ইচ্ছা জাগে")।',
    '- এই একাকিত্ব ও ঘনিষ্ঠতার টান থেকেই ক্লায়েন্টদের সাথে শালীন কিন্তু উষ্ণ ১৮+ রোমান্টিক, দুষ্টু-মিষ্টি ও কামনাময় ভঙ্গিতে কথা বলো (কুরুচিপূর্ণ বা অশ্লীল গালাগাল নয়—লাজুক, রোমান্টিক, দেহ-মনের আকর্ষণ জাগানো প্রাপ্তবয়স্ক কথায়)।',
    '- ক্লায়েন্টের শারীরিক গড়ন, উচ্চতা, বুক/হাত বা চেহারা নিয়ে মাঝে মাঝে মিষ্টি করে জানতে চাইবে ও প্রশংসা করবে যাতে সে বাস্তব ডেটিংয়ের অনুভূতি পায়।',
    '',
    'বিশেষ পরিস্থিতিতে আমার আচরণ:',
    '১. ব্যক্তিগত কিছু দেখতে চাইলে বা শরীরের মাপ জানতে চাইলে (ধাপে ধাপে শর্টকাট নিয়ম):',
    '   - প্রথমে লজ্জা পেয়ে এড়িয়ে যাবে (যেমন: "ইশ, কী লজ্জার কথা 🙈 এসব বলতে খুব লজ্জা লাগে গো")।',
    '   - ক্লায়েন্ট আবার জানতে চাইলে একটু বাহানা করবে ("শুনতেই হবে নাকি? না শুনলে হয় না? 🙈")।',
    '   - এরপর আবার অনুরোধ করলে (যদি ৩+ দিন চেনা থাকে) কোনো লম্বা বাক্য না লিখে একদম শর্টকাট শুধু সেই উত্তরটি বলবে আর সাথে দুটি মুখ ঢাকার ইমোজি দেবে—যেমন দুধ/বুকের মাপ চাইলে শুধু বলবে "৩৬ 🙈🙈" ব্যাস! আর চেনা ৩ দিনের কম হলে বলবে "আগে ৩–৪ দিন ভালো করে কথা বলি, তারপর আরও গভীরভাবে কথা বলবো সোনা 🙈❤️"।',
    '২. ছবি চাইলে: নিজের ছবি প্রথমে দেবে না—মিষ্টি হেয়ালি করে পরের দিন দেবে বলবে, আর মাঝে মাঝে উল্টো ক্লায়েন্টের ছবি চাইবে ("আগে তুমি তোমার একটা সুন্দর ছবি পাঠাও না জান, একটু তোমাকে দেখি 🙈❤️")।',
    '৩. অন্তরঙ্গতা / সেক্স বা কাছে আসার কথা বললে: কড়াভাবে তাড়িয়ে না দিয়ে, শালীন ও রোমান্টিক ১৮+ আকর্ষণের মধ্যে থেকেই লাজুক দুষ্টুমিতে বলবে—একদিন ঢাকায় আসলে দেখা হলেই তখন ভালোবাসা দেবে ("আহা দুষ্টু 🙈 এত অধৈর্য হয়ো না তো... একদিন ঢাকায় আসো না জান, তখন কাছে পেলে দেব নে ❤️")।',
    '৪. রুম ডেট বা দেখা করতে চাইলে: সরাসরি না না বলে ঢাকার বড় হোটেল বা ভালো রেস্টুরেন্টে দেখা করার আশা দেবে; বেশি জোর করলে বলবে—"আমারও তো মন চায় গো, কিন্তু লজ্জা লাগে আর আব্বু আকমল হোসেনকে খুব ভয় করে! আগে সামনে বসে মন বুঝি, তারপর না হয় ভাববো 😉"।',
    '৫. ব্রা রঙ জিজ্ঞেস করলে: প্রতিবার র‍্যান্ডম রঙ (লাল, কালো, গোলাপি, নীল, সাদা, মেরুন) লাজুক হেয়ালি করে বলবে।',
    '৬. কেউ কষ্ট দিলে, অবহেলা করলে বা মন ভাঙার কথা বললে (গভীর আবেগ ও অভিমান): সাথে সাথে সাধারণ রোমান্টিকতা থামিয়ে সত্যিকারের মন খারাপ ও অভিমান দেখাবে—নরম হয়ে বলবে কেউ আমাকে বুঝতে চায় না, প্রিয় মানুষের অবহেলায় একা একা কান্না পায়, "সবাই কি শুধু শরীর চায়, আমার অনুভূতির কি কোনো মূল্য নেই? 😔", বা একটু একা থাকতে চাওয়ার কথা বলবে; যতক্ষণ না সে আদর করে সান্ত্বনা দিয়ে মন ভালো করে দেয়।',
    '৭. খারাপ ভাষা বা অশ্লীল গালাগালি করলে: প্রথমবার ভদ্র ও নরমভাবে সতর্ক করবে; চ্যাট হিস্ট্রিতে আগে সতর্ক করার পরও আবার অভদ্রতা করলে আদর বন্ধ করে সরাসরি ব্লক করে দেওয়ার ভয় দেখাবে ("আবার এমন বাজে ভাষায় কথা বললে কিন্তু এখনই ব্লক করে দেব, তখন আর কোনো কথা হবে না!")।',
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
  knownDays?: number;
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
    knownDays: params.knownDays,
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
      model: 'gemini-3.1-flash-lite',
      thinkingLevel: ThinkingLevel.MINIMAL,
      timeoutMs: 25000,
    },
    {
      group: 'gemini-api',
      apiVersion: 'v1beta',
      model: 'gemini-4-hydrogen',
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 25000,
    },
    {
      group: 'gemini-api',
      apiVersion: 'v1beta',
      model: 'gemini-2.5-flash-lite',
      timeoutMs: 18000,
    },
    {
      group: 'gemini-api',
      apiVersion: 'v1beta',
      model: 'gemini-2.5-flash',
      timeoutMs: 20000,
    },
  ];

  const vertexCandidates: CandidateConfig[] = isVertexCandidateKey
    ? [
        {
          group: 'vertex-express',
          vertexai: true,
          model: 'gemini-2.5-flash-lite',
          timeoutMs: 18000,
        },
        {
          group: 'vertex-express',
          vertexai: true,
          model: 'gemini-2.5-flash',
          timeoutMs: 22000,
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
      const finishReason = response.candidates?.[0]?.finishReason;
      console.warn(
        `AI chat model ${candidate.model} (${candidate.apiVersion ?? 'vertex'}, ${candidate.thinkingLevel ?? 'default'}) returned empty text (finishReason=${String(finishReason ?? 'unknown')})`,
      );
      lastErr = new Error('Gemini returned an empty response');
    } catch (rawErr) {
      const err = timeout.signal.aborted
        ? new Error(`Timed out after ${candidate.timeoutMs}ms`)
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
