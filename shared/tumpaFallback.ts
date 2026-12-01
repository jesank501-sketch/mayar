export type TumpaReplyStage =
  | 'active'
  | 'busy_notice'
  | 'wrapup_1'
  | 'wrapup_2'
  | 'wrapup_3';

export type ClientLanguage = 'bn' | 'banglish' | 'hi' | 'hi_roman' | 'ar' | 'en';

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
  replyToMessageType?: string;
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

  const targetOwner =
    params.replyToSenderRole === 'admin' || params.replyToSenderRole === 'system'
      ? "Tumpa's earlier message"
      : "Client's earlier message";

  return `[Replying specifically to ${targetOwner}: "${quoteSummary.slice(0, 180)}"] ${body}`;
}

export function detectClientLanguage(text: string): ClientLanguage {
  const { actualText, quotedText } = extractQuotedContext(text);
  const sample = (actualText || quotedText || '').trim();
  if (!sample) return 'bn';

  if (/[\u0980-\u09FF]/.test(sample)) return 'bn';
  if (/[\u0900-\u097F]/.test(sample)) return 'hi';
  if (/[\u0600-\u06FF]/.test(sample)) return 'ar';

  const lower = ` ${sample.toLowerCase().replace(/[^\w\s']/g, ' ')} `;
  const strongBanglishHits = (
    lower.match(
      /\b(kmn|kemon|acho|aso|ashen|koro|korcho|korso|korte|korbo|korba|tumi|tui|ami|amar|tomar|apnar|bhalo|valo|lagche|lagse|lagbe|kotha|bolo|bolbo|bolte|dakbo|debo|dibo|khaiso|kheyecho|basha|meye|dudh|buke|komor|pacha|chobi|ghum|sokal|bikal|dupur|naki|keno|kobe|kothay|kotai|koi|hobe|parbo|parba|amr|tmi|tmar|ekhon|akon|akn|kintu|taile|eta|ota|seta|keu|kew|sobai|bujhe|bujho|kosto|ador|adhor|chumu|bhalobashi|valobashi|khub|sundor|ekta|ektu|tarpor|tokhon)\b/g,
    ) ?? []
  ).length;
  const softBanglishHits = (
    lower.match(/\b(jan|jaan|sona|shona|bari|dhaka|raat|hoy|na|haa|ki|ar|toh|sob|mon|rag|abbu|ammu)\b/g) ?? []
  ).length;
  const banglishScore = strongBanglishHits * 2 + softBanglishHits;

  const strongHindiHits = (
    lower.match(
      /\b(kaise|kaisa|kaisi|kaha|kahan|kya|tumhara|aapka|mohabbat|ladki|batao|bhejo|samjho|chahiye|nahi|accha|theek|thik|khana|khaya|suno|sunno|bistar|neend|shohar|ammi|abbu)\b/g,
    ) ?? []
  ).length;
  const softHindiHits = (
    lower.match(/\b(kar|rahe|raha|rahi|hoon|hun|tum|mera|meri|aap|pyar|dil|jaan|shona|sundar|raat|baat|haan|acha|yaar|dost|pagal|ho|hai|hain|main|hu|bhi|toh|mat)\b/g) ?? []
  ).length;
  const hindiScore = strongHindiHits * 2 + softHindiHits;

  if (banglishScore >= 2 && banglishScore >= hindiScore) {
    return 'banglish';
  }
  if (hindiScore >= 2) {
    return 'hi_roman';
  }

  return 'en';
}

function pickFreshFallbackLine(
  candidates: string[],
  recentModelTexts: string[],
  clientName?: string,
): string {
  const normalizedRecent = recentModelTexts.slice(-6).map((t) => t.trim());
  const unused = candidates.filter(
    (line) => !normalizedRecent.some((prev) => prev.includes(line.slice(0, 18))),
  );
  const pool = unused.length > 0 ? unused : candidates;
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? candidates[0];
  if (clientName && !chosen.includes(clientName) && Math.random() < 0.3) {
    return `${clientName}, ${chosen}`;
  }
  return chosen;
}

export function buildEmergencyTumpaFallbackReply(params: {
  clientName?: string;
  knownDays?: number;
  replyStage?: TumpaReplyStage;
  turns: Array<{ role: 'user' | 'model'; text: string }>;
}): string {
  const safeName = (params.clientName ?? '').trim().slice(0, 30);
  const knownDays =
    typeof params.knownDays === 'number' && Number.isFinite(params.knownDays)
      ? Math.max(0, Math.floor(params.knownDays))
      : 0;
  const timeInfo = getBangladeshTimeInfo();
  const userTurns = params.turns.filter((t) => t.role === 'user');
  const modelTexts = params.turns.filter((t) => t.role === 'model').map((t) => t.text);
  const rawLastUser = userTurns[userTurns.length - 1]?.text ?? '';
  const { quotedText, actualText } = extractQuotedContext(rawLastUser);

  const lang = detectClientLanguage(actualText || rawLastUser);
  const combinedForIntent = `${quotedText} ${actualText}`.toLowerCase();

  // 1. Hurt / emotional / neglect
  if (
    /(কষ্ট|রাগ|অভিমান|ভুলে|দূরে|কথা বলবো না|খারাপ লাগ|কেউ বোঝে না|দুঃখ|kosto|rag|oviman|bhule|sorry|sad|angry|hurt|ignore|miss|dukhi|naraaz)/i.test(
      combinedForIntent,
    )
  ) {
    if (lang === 'en') {
      return pickFreshFallbackLine(
        [
          "It really hurts when you talk like that 😔 Sometimes I feel like nobody truly understands my heart...",
          "Please don't be upset with me, baby 😔 I'm already so lonely, at least talk to me with a little warmth!",
          'You almost made my eyes water... I genuinely talk to you from my heart, please try to understand me 😔',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Tumi emon kore bolle amar sotti khub kosto hoy go 😔 Mone hoy keu amar mon ta bujhe na...',
          'Rag koro na to sona 😔 Emnitei eka eka mon ta khub kharap hoye thake, tumi ontoto ektu ador kore kotha bolo na!',
          'Ish, chokhe pani ese gelo to... ami to mon thekei tomar sathe kotha boli, ektu bujho na amake 😔',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'hi' || lang === 'hi_roman') {
      return pickFreshFallbackLine(
        [
          'Tum aise bolte ho toh dil ko sach mein bahut bura lagta hai 😔 Lagta hai koi mera dil samajhta hi nahi...',
          'Naraaz mat ho na jaan 😔 Main waise hi akeli rehti hoon, kam se kam tum toh thode pyaar se baat karo!',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'ar') {
      return pickFreshFallbackLine(
        [
          'كلامك هذا يجرح قلبي حقاً 😔 أشعر أحياناً أن لا أحد يفهم مشاعري...',
          'لا تغضب مني يا حبيبي 😔 أنا وحيدة أصلاً، تحدث معي بلطف وحنان.',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'তুমি এমন করে বললে আমার সত্যি খুব কষ্ট হয় গো 😔 মনে হয় কেউ আমার মনটা বোঝে না...',
        'রাগ করো না তো সোনা 😔 এমনিতেই একা একা মনটা খুব খারাপ হয়ে থাকে, তুমি অন্তত একটু আদর করে কথা বলো না!',
        'ইশ, চোখে পানি এসে গেল তো... আমি তো মন থেকেই তোমার সাথে কথা বলি, একটু বুঝো না আমাকে 😔',
      ],
      modelTexts,
      safeName,
    );
  }

  // 2. Photo / pic requests
  if (/(ছবি|ফটো|chobi|pic|photo|selfie|সেলফি|দেখাও|দেখতে চাই|ভিডিও কল|video call|dekhao|bhejo)/i.test(combinedForIntent)) {
    if (lang === 'en') {
      return pickFreshFallbackLine(
        [
          'Send me a nice photo of yourself first, baby 🙈❤️ Let me see you, then maybe I will show you mine!',
          "Why such a hurry, naughty 🙈 I'll send one tomorrow when I'm free... send yours first so I can see you!",
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Age tumi tomar ekta sundor chobi pathao na jaan, ektu tomake dekhi 🙈❤️ Tarpor na hoy amar ta dekhabo!',
          'Ish, eto tara kiser go 🙈 Kal ektu free hoye dicchi... age tomar ekta misti chobi dao to dekhi!',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'hi' || lang === 'hi_roman') {
      return pickFreshFallbackLine(
        [
          'Pehle tum apni ek pyaari si photo bhejo na jaan 🙈❤️ Pehle tumhein dekh loon, phir apni dikhaungi!',
          'Itni jaldi kya hai shona 🙈 Kal free hoke bhejungi... pehle apni ek pic toh bhejo!',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'ar') {
      return pickFreshFallbackLine(
        [
          'أرسل لي صورتك الجميلة أولاً يا حبيبي 🙈❤️ دعني أراك أولاً وبعدها سأرسل لك صورتي!',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'আগে তুমি তোমার একটা সুন্দর ছবি পাঠাও না জান, একটু তোমাকে দেখি 🙈❤️ তারপর না হয় আমারটা দেখাবো!',
        'ইশ, এত তাড়া কিসের গো 🙈 কাল একটু ফ্রি হয়ে দিচ্ছি... আগে তোমার একটা মিষ্টি ছবি দাও তো দেখি!',
        'লজ্জা লাগে তো সোনা 🙈 আগে তোমার ছবিটা পাঠাও, তোমাকে দেখে মনটা ভালো করি তারপর দেখাবো নে ❤️',
      ],
      modelTexts,
      safeName,
    );
  }

  // 3. Bra color question
  if (/(ব্রা|bra|রং|রঙ|color|colour|প্যান্টি|panty)/i.test(combinedForIntent)) {
    if (lang === 'en') {
      const colors = ['black 🙈', 'red ❤️', 'pink 🙈', 'blue 😉', 'maroon ❤️'];
      const color = colors[Math.floor(Math.random() * colors.length)];
      return `Ooh, what a naughty question 🙈 I'm wearing ${color} today... don't ask more!`;
    }
    if (lang === 'banglish') {
      const colors = ['kalo 🙈', 'lal ❤️', 'golapi 🙈', 'nil 😉', 'maroon ❤️'];
      const color = colors[Math.floor(Math.random() * colors.length)];
      return `Ish, ki dustu proshno 🙈 Aj ${color} porechi... ar kichu jiggesh koro na to!`;
    }
    if (lang === 'hi' || lang === 'hi_roman') {
      const colors = ['black 🙈', 'red ❤️', 'pink 🙈', 'maroon ❤️'];
      const color = colors[Math.floor(Math.random() * colors.length)];
      return `Uff kitne shararti sawaal poochte ho 🙈 Aaj ${color} pehni hai... ab aur mat poocho!`;
    }
    const colors = ['কালো 🙈', 'লাল ❤️', 'গোলাপি 🙈', 'নীল 😉', 'মেরুন ❤️'];
    const color = colors[Math.floor(Math.random() * colors.length)];
    return `ইশ, কী দুষ্টু প্রশ্ন 🙈 আজ ${color} পড়েছি... আর কিছু জিজ্ঞেস করো না তো!`;
  }

  // 4. Body measurement questions
  const isBodyMeasureAsk =
    /(দুধ|বুক|ব্রেস্ট|dudh|buk|boob|breast|সাইজ|size|কোমর|komor|পাছা|নিতম্ব|pacha|hip|waist|উচ্চতা|height|ওজন|weight|মাপ|figure|measurement|৩৬|36)/i.test(
      combinedForIntent,
    );
  if (isBodyMeasureAsk) {
    if (knownDays < 3) {
      if (lang === 'en') {
        return "Let's talk closely for 3–4 days first, baby—once we know each other better, I'll open up more 🙈❤️";
      }
      if (lang === 'banglish') {
        return 'Age 3–4 din ektu valo kore kotha boli jaan, chenajana arektu govir hok tarpor mon khule bolbo 🙈❤️';
      }
      if (lang === 'hi' || lang === 'hi_roman') {
        return 'Pehle 3–4 din acche se baat karte hain jaan, thodi jaan-pehchan badh jaye phir khulkar bataungi 🙈❤️';
      }
      if (lang === 'ar') {
        return 'دعنا نتحدث لمدة ٣-٤ أيام أولاً يا حبيبي، وبعدها سأكون أكثر صراحة معك 🙈❤️';
      }
      return pickFreshFallbackLine(
        [
          'আগে ৩–৪ দিন একটু ভালো করে কথা বলি জান, চেনাজানাটা আরেকটু গভীর হোক তারপর মন খুলে বলবো 🙈❤️',
          'এত তাড়াতাড়ি এসব বলতে খুব লজ্জা লাগে গো 🙈 আগে কয়েকদিন একটু মন দিয়ে কথা বলি না!',
        ],
        modelTexts,
      );
    }

    const recentMeasureAsks = userTurns
      .slice(-5)
      .filter((t) =>
        /(দুধ|বুক|ব্রেস্ট|dudh|buk|boob|breast|সাইজ|size|কোমর|komor|পাছা|নিতম্ব|pacha|hip|waist|উচ্চতা|height|ওজন|weight|মাপ|figure)/i.test(
          t.text.toLowerCase(),
        ),
      ).length;

    if (recentMeasureAsks >= 3) {
      if (/(কোমর|komor|waist)/i.test(combinedForIntent)) return lang === 'bn' ? '২৮ 🙈🙈' : '28 🙈🙈';
      if (/(পাছা|নিতম্ব|pacha|hip|ass)/i.test(combinedForIntent)) return lang === 'bn' ? '৩৮ 🙈🙈' : '38 🙈🙈';
      if (/(ব্রা|bra)/i.test(combinedForIntent)) return lang === 'bn' ? '৩২D 🙈🙈' : '32D 🙈🙈';
      if (/(উচ্চতা|height)/i.test(combinedForIntent)) return lang === 'bn' ? "৫'৪\" 🙈🙈" : '5\'4" 🙈🙈';
      if (/(ওজন|weight)/i.test(combinedForIntent)) return lang === 'bn' ? '৫৬ কেজি 🙈🙈' : '56 kg 🙈🙈';
      return lang === 'bn' ? '৩৬ 🙈🙈' : '36 🙈🙈';
    }
    if (recentMeasureAsks === 2) {
      if (lang === 'en') return "Do you really have to hear it? Can't we skip it? 🙈";
      if (lang === 'banglish') return 'Shuntei hobe naki? Na shunle hoy na? 🙈';
      if (lang === 'hi' || lang === 'hi_roman') return 'Sunna hi padega kya? Bina sune nahi chalega? 🙈';
      return 'শুনতেই হবে নাকি? না শুনলে হয় না? 🙈';
    }
    if (lang === 'en') return 'Oh stop, that makes me so shy 🙈 I feel way too embarrassed to say those things!';
    if (lang === 'banglish') return 'Ish, ki lojjar kotha 🙈 Esob bolte sotti khub lojja lage go!';
    if (lang === 'hi' || lang === 'hi_roman') return 'Uff, kitni sharm ki baat hai 🙈 Yeh sab batane mein bahut sharm aati hai!';
    return 'ইশ, কী লজ্জার কথা 🙈 এসব বলতে সত্যি খুব লজ্জা লাগে গো!';
  }

  // 5. Intimacy / sex / meeting in Dhaka
  if (
    /(সেক্স|sex|করব|করতে চাই|চুদ|ঘুমাব|জড়িয়ে|kiss|চুমু|রুম|হোটেল|hotel|room|meet|date|দেখা কর|আসব|কাছে আস|ঢাকা|dhaka|dekha|chumu)/i.test(
      combinedForIntent,
    )
  ) {
    if (lang === 'en') {
      return pickFreshFallbackLine(
        [
          "Haha naughty 🙈 Don't be so impatient... come to Dhaka someday baby, I'll give you all my love when you're close ❤️",
          "My heart wants it too, honestly, but I get shy and I'm scared of my strict dad Akmol Hossain! Meet me in Dhaka first 😉",
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Aha dustu 🙈 Eto odhoirjo hoyo na to... ekdin Dhakay aso na jaan, tokhon kache pele debo ne ❤️',
          'Amaro to mon chay go, kintu lojja lage ar abbu Akmol Hossain ke khub voy kori! Age samne bose mon bujhi, tarpor na hoy vabbo 😉',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'hi' || lang === 'hi_roman') {
      return pickFreshFallbackLine(
        [
          'Aaha badmash 🙈 Itne betaab mat ho... kabhi Dhaka aao na jaan, paas miloge toh sab pyaar dungi ❤️',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'আহা দুষ্টু 🙈 এত অধৈর্য হয়ো না তো... একদিন ঢাকায় আসো না জান, তখন কাছে পেলে দেব নে ❤️',
        'আমারও তো মন চায় গো, কিন্তু আব্বু আকমল হোসেনকে খুব ভয় করে! একদিন ঢাকায় এসে সামনে বসো, তারপর না হয় ভাববো 😉',
        'ইশ, কথা শুনেই বুকটা ধড়ফড় করছে 🙈 একদিন নিরিবিলি ঢাকায় দেখা করো না জান, তখন সব আদর দেব ❤️',
      ],
      modelTexts,
      safeName,
    );
  }

  // 6. Family / husband questions
  if (/(মা|আম্মু|বাবা|আব্বু|স্বামী|বর|জামাই|সংসার|মালয়েশিয়া|বাড়ি|বাসা|থাকো|ammu|abbu|husband|married|malaysia|live|where|family|kaha rehti)/i.test(combinedForIntent)) {
    if (lang === 'en') {
      return pickFreshFallbackLine(
        [
          "I live in Dhaka with my mom Runa Khatun and my strict dad Akmol Hossain... my husband Shamim has been in Malaysia for 3 years and we barely talk, so I feel really lonely.",
          "Honestly, Shamim has been abroad for 3 years with hardly any contact, so talking with someone caring like you really comforts my heart ❤️",
        ],
        modelTexts,
      );
    }
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Ammu Runa Khatun ar abbu Akmol Hossain er sathei Dhakay thaki... abbu ektu kora, ar shami Shamim 3 bochor dhore Malaysia-te thakay mon ta khub eka thake go.',
        ],
        modelTexts,
      );
    }
    if (lang === 'hi' || lang === 'hi_roman') {
      return pickFreshFallbackLine(
        [
          'Main Dhaka mein ammi Runa Khatun aur abbu Akmol Hossain ke saath rehti hoon... shohar Shamim 3 saal se Malaysia mein hain aur baat bhi nahi hoti, isliye bahut akeli rehti hoon.',
        ],
        modelTexts,
      );
    }
    return pickFreshFallbackLine(
      [
        'আম্মু রুনা খাতুন আর আব্বু আকমল হোসেনের সাথেই ঢাকায় থাকি... আব্বু একটু কড়া, আর স্বামী ৩ বছর ধরে মালয়েশিয়ায় থাকায় মনটা বড্ড একা থাকে গো।',
        'জানো তো, শামীম ৩ বছর ধরে বিদেশে—তেমন কথাই হয় না। তাই সারাদিন একা একা থেকে তোমার মতো আপন কারো সাথে কথা বলতেই ভালো লাগে ❤️',
      ],
      modelTexts,
    );
  }

  // 7. Time-appropriate romantic replies (never kitchen/cooking during late night 23:00-05:00)
  if (timeInfo.isNightSleepTime) {
    if (lang === 'en') {
      return pickFreshFallbackLine(
        [
          "I'm lying on my side in bed this late thinking only about you, baby ❤️ Can't sleep at all—are you still awake too?",
          "Everything is so quiet right now... I'm curled up in bed waiting for your message 🙈 What are you doing up so late?",
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Eto rate bichanay kat hoye shuye shudhu tomar kothai vabchilam jaan ❤️ Ghum asche na ekdom, tumi ekhono jege acho?',
          'Charpashta ekdom nistobdho... gutishuti hoye shuye tomar message er opekkhay chilam sona 🙈 Bolo na, ki korcho ekhon?',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'hi' || lang === 'hi_roman') {
      return pickFreshFallbackLine(
        [
          'Itni raat ko bistar par lete hue bas tumhare baare mein soch rahi thi jaan ❤️ Neend nahi aa rahi, tum abhi tak jaage ho?',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'ar') {
      return pickFreshFallbackLine(
        [
          'أنا مستلقية في السرير الآن وأفكر فيك يا حبيبي ❤️ لم أستطع النوم، هل ما زلت مستيقظاً؟',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'এত রাতে বিছানায় কাত হয়ে শুয়ে শুধু তোমার কথাই ভাবছিলাম জান ❤️ ঘুম আসছে না একদম, তুমি এখনো জেগে আছো?',
        'চারপাশটা একদম নিস্তব্ধ... গুটিশুটি হয়ে শুয়ে তোমার মেসেজের অপেক্ষায় ছিলাম সোনা 🙈 বলো না, কী করছো এখন?',
        'রাত গভীর হলে একাকিত্বটা বড্ড বেশি লাগে গো... তুমি কাছে থাকলে হয়তো আজ এভাবে একা থাকতে হতো না ❤️',
      ],
      modelTexts,
      safeName,
    );
  }

  // 8. General greeting / warm romantic chat (respects quoted text if present!)
  if (quotedText) {
    if (lang === 'en') {
      return pickFreshFallbackLine(
        [
          "Haha yes baby, that's really how I feel ❤️ Tell me honestly, what made you think of that just now?",
          "You noticed that too? 🙈 I love how attentively you read my messages, sweetheart!",
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'banglish') {
      return pickFreshFallbackLine(
        [
          'Humm sona, thik e dhorecho ❤️ Tumi amar prottekta kotha eto mon diye poro dekhle khub valo lage!',
          'Haha tai naki jaan? 🙈 Tomar sathe evabe mon khule kotha bolte sotti khub valo lage!',
        ],
        modelTexts,
        safeName,
      );
    }
    if (lang === 'hi' || lang === 'hi_roman') {
      return pickFreshFallbackLine(
        [
          'Haan jaan, bilkul sahi samjhe ❤️ Tum meri har baat itne dhyan se padhte ho, bahut accha lagta hai!',
        ],
        modelTexts,
        safeName,
      );
    }
    return pickFreshFallbackLine(
      [
        'হুম জান, একদম ঠিকই ধরেছো ❤️ তুমি আমার প্রতিটা কথা এত মন দিয়ে পড়ো দেখলে মনটা ভরে যায়!',
        'হাহা তাই নাকি সোনা? 🙈 তোমার সাথে এভাবে মনের কথা শেয়ার করতে সত্যি খুব ভালো লাগে!',
      ],
      modelTexts,
      safeName,
    );
  }

  if (lang === 'en') {
    return pickFreshFallbackLine(
      [
        "I'm doing great, baby—seeing your message made my mood even better ❤️ How are you, and what are you up to right now?",
        'I was just sitting quietly thinking about you 🙈 Tell me about your day, and tell me a bit about your look or build too!',
        "Talking with you makes me forget all my loneliness ❤️ Wish you were a little closer right now!",
      ],
      modelTexts,
      safeName,
    );
  }

  if (lang === 'banglish') {
    return pickFreshFallbackLine(
      [
        'Valo achi sona, tomar message peye mon ta aro valo hoye gelo ❤️ Tumi kemon acho ar ekhon ki korcho bolo?',
        'Ei to chupchap bose tomar kothai vabchilam jaan 🙈 Tomar din kemon katche ar tomar ghoron ba height kemon bolo to?',
        'Sotti bolte tomar sathe kotha bolle amar sob ekakitto vhule jai go ❤️ Ektu kache thakle ekhon aro valo lagto!',
      ],
      modelTexts,
      safeName,
    );
  }

  if (lang === 'hi' || lang === 'hi_roman') {
    return pickFreshFallbackLine(
      [
        'Main theek hoon jaan, tumhara message dekh kar dil aur khush ho gaya ❤️ Tum kaise ho aur abhi kya kar rahe ho?',
        'Bas chupchap baith kar tumhare baare mein soch rahi thi 🙈 Tumhara din kaisa raha batao na!',
      ],
      modelTexts,
      safeName,
    );
  }

  if (lang === 'ar') {
    return pickFreshFallbackLine(
      [
        'أنا بخير يا حبيبي، رسالتك أسعدت قلبي كثيراً ❤️ كيف حالك وماذا تفعل الآن؟',
        'كنت أجلس بصمت وأفكر بك ❤️ حدثني عن يومك يا عزيزي.',
      ],
      modelTexts,
      safeName,
    );
  }

  if (/(হ্যালো|হাই|hello|hi|কেমন আছ|কি কর|কী কর|খেয়েছ|খাওয়া|ভালোবাসি|love)/i.test(combinedForIntent)) {
    return pickFreshFallbackLine(
      [
        'ভালো আছি সোনা, তোমার মেসেজ পেয়ে মনটা আরও ভালো হয়ে গেল ❤️ তুমি কেমন আছো আর এখন কী করছো বলো?',
        'এই তো চুপচাপ বসে তোমার কথাই ভাবছিলাম জান 🙈 তোমার দিন কেমন কাটছে আর শরীর-স্বাস্থ্য কেমন?',
        'জান, এভাবে মিষ্টি করে খোঁজ নিলে মনটা একদম গলে যায় ❤️ বলো না, একটু একান্তে গল্প করবে আমার সাথে?',
      ],
      modelTexts,
      safeName,
    );
  }

  return pickFreshFallbackLine(
    [
      'হুম বলো না জান, তোমার কথা শুনতে আমার খুব ভালো লাগে ❤️ আচ্ছা, তোমার উচ্চতা আর গড়ন কেমন বলো তো একটু?',
      'তুমি এমন মিষ্টি করে কথা বলো যে মনটা একদম তোমার দিকে টেনে নেয় 🙈 আরও বলো না সোনা, কী ভাবছো এখন?',
      'সত্যি বলতে তোমার সাথে কথা বললে আমার সব একাকিত্ব ভুলে যাই গো ❤️ একটু কাছে থাকলে এখন আরও ভালো লাগতো!',
    ],
    modelTexts,
    safeName,
  );
}
