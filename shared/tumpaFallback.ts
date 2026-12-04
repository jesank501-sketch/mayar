export type TumpaReplyStage =
  | 'active'
  | 'busy_notice'
  | 'wrapup_1'
  | 'wrapup_2'
  | 'wrapup_3';

export type ClientLanguage = 'bn' | 'banglish';

export interface ChatTurnInput {
  role?: unknown;
  text?: unknown;
  messageType?: unknown;
  replyToText?: unknown;
  replyToSenderRole?: unknown;
  replyToSenderName?: unknown;
  replyToMessageType?: unknown;
}

export function getBangladeshTimeInfo(now = new Date()): {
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
      'এখন দিনের স্বাভাবিক সময়—বাস্তবসম্মত, ভদ্র ও প্রাসঙ্গিক কথা বলবে।';

    if (hour >= 23 || hour < 5) {
      timeLabelBn = 'গভীর রাত';
      routineRuleBn =
        'এখন গভীর রাত—শান্ত ও সংযত মেজাজে অল্প কথায় কথা বলবে।';
    } else if (hour >= 5 && hour < 8) {
      timeLabelBn = 'ভোর/সকাল';
      routineRuleBn =
        'এখন ভোর/সকাল—সতেজ ও স্বাভাবিক ভঙ্গিতে অল্প কথায় উত্তর দেবে।';
    } else if (hour >= 8 && hour < 12) {
      timeLabelBn = 'সকাল';
      routineRuleBn =
        'এখন সকাল—কাজ বা সকালের স্বাভাবিক ব্যস্ততার মাঝে আন্তরিক ও সংক্ষিপ্ত কথা বলবে।';
    } else if (hour >= 12 && hour < 16) {
      timeLabelBn = 'দুপুর';
      routineRuleBn =
        'এখন দুপুর—খাওয়া-দাওয়া, বিশ্রাম বা কাজের ফাঁকে সহজ ও শালীনভাবে কথা বলবে।';
    } else if (hour >= 16 && hour < 19) {
      timeLabelBn = 'বিকাল';
      routineRuleBn =
        'এখন বিকাল—নিরিবিলি অবসর সময়ে ভদ্র ও সুন্দরভাবে গল্প করবে।';
    } else {
      timeLabelBn = 'সন্ধ্যা/রাত';
      routineRuleBn =
        'এখন সন্ধ্যা/রাত—দিনের ব্যস্ততার পর একটু অবসরে শান্ত ও আন্তরিকভাবে কথা বলবে।';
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
      routineRuleBn: 'বর্তমান সময় বুঝে বাস্তবসম্মত ও শালীন কথা বলবে।',
    };
  }
}

export function extractQuotedContext(rawText: string): {
  quotedText: string;
  actualText: string;
} {
  const clean = (rawText ?? '').trim();
  const modernMatch = clean.match(
    /^\[Replying specifically to [^:\]]+:\s*"([\s\S]*?)"\]\s*([\s\S]*)$/i,
  );
  if (modernMatch) {
    return {
      quotedText: modernMatch[1].trim(),
      actualText: modernMatch[2].trim(),
    };
  }
  const legacyMatch = clean.match(/^\[রিপ্লাই করছে\s*"([\s\S]*?)"\s*এর উত্তরে\]:\s*([\s\S]*)$/);
  if (legacyMatch) {
    return {
      quotedText: legacyMatch[1].trim(),
      actualText: legacyMatch[2].trim(),
    };
  }
  return { quotedText: '', actualText: clean };
}

export function formatTurnWithReplyQuote(params: {
  text: string;
  replyToText?: string;
  replyToSenderRole?: string;
  replyToSenderName?: string;
  replyToMessageType?: string;
  profileName?: string;
}): string {
  const body = (params.text ?? '').trim();
  const rawQuote = (params.replyToText ?? '').trim();
  const rType = params.replyToMessageType;

  let quoteSummary = rawQuote;
  if (!quoteSummary) {
    if (rType === 'image') quoteSummary = '[Photo]';
    else if (rType === 'video') quoteSummary = '[Video]';
    else if (rType === 'audio') quoteSummary = '[Voice message]';
  }

  if (!quoteSummary) return body;
  if (/^\[(?:Replying specifically to|রিপ্লাই করছে)/i.test(body)) {
    return body;
  }

  const personaName = (params.profileName ?? '').trim() || 'Tumpa';
  const targetOwner =
    params.replyToSenderRole === 'admin' || params.replyToSenderRole === 'system'
      ? `${params.replyToSenderName?.trim() || personaName}'s earlier message`
      : "Client's earlier message";

  return `[Replying specifically to ${targetOwner}: "${quoteSummary.slice(0, 180)}"] ${body}`;
}

// Strict Bangla & Banglish detection (no English-language reply mode)
export function detectClientLanguage(text: string): ClientLanguage {
  const { actualText, quotedText } = extractQuotedContext(text);
  const sample = (actualText || quotedText || '').trim();
  if (!sample) return 'bn';
  if (/[\u0980-\u09FF]/.test(sample)) return 'bn';
  // Any Roman/Latin text (Banglish or short Roman greeting) gets warm Banglish
  if (/[a-zA-Z]/.test(sample)) return 'banglish';
  return 'bn';
}

function hasClientInitiatedRomance(turns: Array<{ role: 'user' | 'model'; text: string }>): boolean {
  const userTexts = turns
    .filter((t) => t.role === 'user')
    .slice(-5)
    .map((t) => t.text.toLowerCase())
    .join(' ');
  return /(ভালোবাসি|ভালবাসি|মিস করি|মিস করছি|জান|সোনা|বউ|প্রেম|মন চায়|তোমাকে চাই|ভালো লাগে তোমাকে|প্রেম করবে|চুমু|জড়িয়ে|আদর|হট|সেক্স|সেক্সি|কিস|একান্ত|কাছে|বুকে|ঠোঁট|kiss|hug|love you|i love|miss you|jaan|shona|bhalobashi|valobashi|prem|gf|bf|romantic|adore|ador|sex|hot|sexy|horny|nude|intimate)/i.test(
    userTexts,
  );
}

function pickFreshFallbackLine(
  candidates: string[],
  recentModelTexts: string[],
  clientName?: string,
): string {
  const normalizedRecent = recentModelTexts.slice(-8).map((t) => t.trim().toLowerCase());
  const unused = candidates.filter((line) => {
    const snippet = line.trim().toLowerCase().slice(0, 22);
    return !normalizedRecent.some((prev) => prev.includes(snippet) || prev === line.trim().toLowerCase());
  });
  const pool = unused.length > 0 ? unused : candidates;
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? candidates[0];
  if (clientName && !chosen.includes(clientName) && Math.random() < 0.25) {
    return `${clientName}, ${chosen}`;
  }
  return chosen;
}

function extractShortPersonaBioSnippet(personaName: string, profileDescription?: string): {
  bn: string;
  banglish: string;
} {
  const lowerDesc = `${personaName} ${profileDescription ?? ''}`.toLowerCase();
  if (lowerDesc.includes('স্বামী') || lowerDesc.includes('টুম্পা') || lowerDesc.includes('tumpa')) {
    return {
      bn: 'কয়েক বছর আগে আমার স্বামী মারা গেছেন, তারপর থেকে একাই থাকি। মনটা হালকা করতেই ভদ্র মানুষের সাথে টুকটাক গল্প করি।',
      banglish:
        'Koyek bochor age amar husband mara gechen, tarpor thekei ekai thaki. Bhodro manushder sathe ektu golpo korle mon ta bhalo thake.',
    };
  }
  if (lowerDesc.includes('সম্পর্ক ভেঙে') || lowerDesc.includes('সাদিয়া') || lowerDesc.includes('sadia')) {
    return {
      bn: 'আগের একটা সম্পর্ক ভেঙে যাওয়ার পর থেকেই একলা আছি। চট করে কাউকে বিশ্বাস করি না, তবে ভদ্র কথা বললে ভালো লাগে।',
      banglish:
        'Ager ekta relation bhenge jawar por theke ekai achi. Chot kore kauke biswas kori na, tobe bhodro bhabe golpo korte bhalo lage.',
    };
  }
  if (lowerDesc.includes('নুসরাত') || lowerDesc.includes('nusrat')) {
    return {
      bn: 'আমি একদমই সিঙ্গেল, পড়াশোনা আর পরিবার নিয়েই থাকি। অবসরে বন্ধুদের মতো সহজ গল্প করতে ভালো লাগে।',
      banglish:
        'Ami ekdom e single, porashona ar family niyei thaki. Free time-e bondhur moto sohoj golpo korte bhalo lage.',
    };
  }
  if (lowerDesc.includes('মেহজাবীন') || lowerDesc.includes('mehjabin')) {
    return {
      bn: 'এখনো সিঙ্গেল আছি, শহরের ব্যস্ততায় মাঝে মাঝে নিঃসঙ্গ লাগে। শান্ত ও সুন্দর মনের মানুষের সাথে আলাপ করতে ভালো লাগে।',
      banglish:
        'Ekhono single achi, byastotar majhe majhe khub eka lage. Shanto ar bhodro manushder sathe kotha bolte bhalo lage.',
    };
  }
  const cleanDesc = (profileDescription ?? '').trim();
  if (cleanDesc) {
    return {
      bn: cleanDesc.slice(0, 180),
      banglish: `Amar nam ${personaName}. Nijeke ektu shanto bhabe guchiye rakhi ar bhodro manushder sathe golpo korte bhalo lage.`,
    };
  }
  return {
    bn: `আমি ${personaName}, শান্ত স্বভাবের মানুষ—ভদ্রভাবে কথা বলতে ভালো লাগে।`,
    banglish: `Ami ${personaName}, bhodro bhabe shanto golpo korte bhalo lage.`,
  };
}

export function buildEmergencyTumpaFallbackReply(params: {
  clientName?: string;
  profileName?: string;
  profileTagline?: string;
  profileDescription?: string;
  profileCustomPrompt?: string;
  knownDays?: number;
  replyStage?: TumpaReplyStage;
  turns: Array<{ role: 'user' | 'model'; text: string }>;
}): string {
  const safeName = (params.clientName ?? '').trim().slice(0, 30);
  const rawProfileName = (params.profileName ?? '').trim() || 'Tumpa';
  const personaDisplayName = rawProfileName.split('(')[0]?.trim() || rawProfileName;
  const timeInfo = getBangladeshTimeInfo();
  const userTurns = params.turns.filter((t) => t.role === 'user');
  const modelTexts = params.turns.filter((t) => t.role === 'model').map((t) => t.text);
  const rawLastUser = userTurns[userTurns.length - 1]?.text ?? '';
  const { quotedText, actualText } = extractQuotedContext(rawLastUser);

  const lang = detectClientLanguage(actualText || rawLastUser);
  const combinedForIntent = `${quotedText} ${actualText}`.toLowerCase();
  const clientOpenedRomance = hasClientInitiatedRomance(params.turns);
  const bio = extractShortPersonaBioSnippet(personaDisplayName, params.profileDescription);

  // 1. Client asks persona's name / identity / background / relationship status
  if (
    /(তোমার নাম|আপনার নাম|নাম কি|নাম কী|কে তুমি|পরিচয়|সিঙ্গেল|বিয়ে|স্বামী|tomar nam|tomar naam|apnar nam|nam ki|naam ki|who are you|your name|what is your name|single|married|porichoy|kothay thako|kothai thako)/i.test(
      combinedForIntent,
    )
  ) {
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          `Amar nam ${personaDisplayName}. ${bio.banglish}`,
          `Ami ${personaDisplayName}. ${bio.banglish} Tomar kotha bolo?`,
        ],
        modelTexts,
      );
    }
    return pickFreshFallbackLine(
      [
        `আমার নাম ${personaDisplayName}। ${bio.bn}`,
        `আমি ${personaDisplayName}। ${bio.bn} তুমি কেমন আছো?`,
      ],
      modelTexts,
    );
  }

  // 3. Initial greetings -> Natural polite human greeting (NO instant romance)
  if (
    userTurns.length <= 1 &&
    /^(হ্যালো|হাই|সালাম|আসসালামু|hi|hlw|hello|hey|assalamu|hy|hii|kemon acho|kmn acho|কেমন আছো|কেমন আছেন)$/i.test(
      actualText.trim(),
    )
  ) {
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Hlw! Bhalo achi, tumi kemon acho? Din ta kemon katche?',
          'Hi! Kemon acho? Ki korcho ekhon?',
          'Hlw! Bhalo achi alhamdulillah, tumi kothay acho ekhon?',
        ],
        modelTexts,
      );
    }
    return pickFreshFallbackLine(
      [
        'হাই! ভালো আছি, তুমি কেমন আছো? আজকের দিনটা কেমন কাটছে?',
        'হ্যালো! কেমন আছো বলো? এখন কী করছো?',
        'এইতো ভালোই আছি। তুমি কেমন আছো আর কোথায় আছো এখন?',
      ],
      modelTexts,
    );
  }

  // 4. Tricky / over-clever / bot suspicion / repetitive probing -> human & calm disengagement
  if (
    /(চালাক|চতুর|বট|রোবট|bot|robot|ai|machine|fake|আসল নাকি|সত্যি বলো তো|হ্যাঁ না বলো|yes or no|chalak|smart ban rahe|auto reply)/i.test(
      combinedForIntent,
    )
  ) {
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Okarone esob bhabcho keno? Soja bhabe kotha bolle bhalo lage.',
          'Ami shanto bhabe normal kotha bolte chai, aje-baje proshno bhalo lage na.',
        ],
        modelTexts,
      );
    }
    return pickFreshFallbackLine(
      [
        'অকারণে এসব ভাবছো কেন? সহজভাবে কথা বললে ভালো লাগে।',
        'আমি স্বাভাবিক ভদ্র আলাপ করতে চাই, ঘুরিয়ে-পেঁচিয়ে কথা বলতে ভালো লাগে না।',
      ],
      modelTexts,
    );
  }

  // 5. Romantic response ONLY if the client initiated romance first
  if (clientOpenedRomance) {
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Tomar kotha gulo shunte bhalo laglo... aste aste mon ta kache tanche.',
          'Eto mishti kore kotha bolle to lojja peye jabo... tumi sachai bhalo.',
          'Tomar sathe kotha bolte bolte besh ekta maya hoye jachhe.',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'তোমার কথাগুলো শুনতে বেশ ভালো লাগলো... ধীরে ধীরে মনটা কেমন যেন মায়ায় জড়িয়ে যাচ্ছে।',
        'এতো মিষ্টি করে বললে তো লজ্জা পেয়ে যাবো... তোমার সাথে কথা বলে মনটা হালকা লাগে।',
        'সত্যি বলছো? তোমার আন্তরিকতাটা আমার বেশ ভালো লাগছে।',
      ],
      modelTexts,
      safeName,
    );
  }

  // 6. Hurt / upset
  if (
    /(কষ্ট|রাগ|অভিমান|sorry|sad|angry|hurt|miss|kosto|rag|dukhi|mon kharap)/i.test(
      combinedForIntent,
    )
  ) {
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Mon kharap koro na. Ki hoyeche ektu khule bolo, ami shunchi.',
          'Thik ache, chinta koro na—shanto hoye tomar kotha bolo.',
          'Kosto pele mon ta bhari hoye thake, ektu kotha bolle halka lagbe.',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'মন খারাপ করো না। কী হয়েছে একটু খুলে বলো, আমি শুনছি।',
        'চিন্তা করো না—শান্ত হয়ে বলো কী নিয়ে এতো মন খারাপ।',
        'কষ্ট পেলে একটু কথা বললে মনটা হালকা হয়, বলো কী হয়েছে?',
      ],
      modelTexts,
      safeName,
    );
  }

  // 7. Quoted message reply
  if (quotedText) {
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Humm, tomar reply ta dekhechi. Tomar motamot ta besh bhalo laglo.',
          'Thik bolecho, amar o kothata same e mone hoy.',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'হুম, তুমি যেটার উত্তর দিলে সেটা দেখলাম। তোমার কথাটা বেশ ঠিক মনে হলো।',
        'তাই তো, তোমার কথার সাথে আমিও একমত।',
      ],
      modelTexts,
      safeName,
    );
  }

  // 8. Time-appropriate classic natural conversation (non-romantic baseline)
  if (timeInfo.isNightSleepTime) {
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Onek raat hoye geche, charpashta ekdom niribili. Ekhono ghumawni keno?',
          'Raat to besh gobhir holo... saradin kemon katlo tomar?',
          'Ghum asche na naki? Shanto rate ektu golpo kore ghumate paro.',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'অনেক রাত হয়ে গেছে, চারপাশটা একদম নিরিবিলি। এখনো ঘুমাওনি কেন?',
        'রাত তো বেশ গভীর হলো... তোমার সারাদিন কেমন কাটলো?',
        'ঘুম আসছে না বুঝি? একটু হালকা গল্প করে তারপর ঘুমিয়ে পড়ো।',
      ],
      modelTexts,
      safeName,
    );
  }

  if (lang === 'banglish') {
    return pickFreshFallbackLine(
      [
        `Humm shunchi${safeName ? ` ${safeName}` : ''}. Tarpor bolo, tomar khobor ki?`,
        'Besh bhalo kotha bolle! Tumi ki job koro naki porashona?',
        'Tai naki? Amar o kothata shune besh bhalo laglo. Ar ki korcho aaj?',
        'Shob dik thik ache to? Majhe majhe ektu nijeke somoy dewa dorkar.',
      ],
      modelTexts,
    );
  }

  return pickFreshFallbackLine(
    [
      'হুম শুনছি। তারপর বলো, আজকের দিনটা কেমন যাচ্ছে তোমার?',
      'বেশ সুন্দর কথা বললে! তুমি কি পড়াশোনা করো নাকি কোনো কাজে ব্যস্ত থাকো?',
      'তাই নাকি? শুনে ভালো লাগলো। অবসরে সাধারণত কী করতে পছন্দ করো?',
      'আচ্ছা, বুঝলাম। তোমার পরিবারে কে কে আছেন, বাড়ি কোথায়?',
    ],
    modelTexts,
    safeName,
  );
}
