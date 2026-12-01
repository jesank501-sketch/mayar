import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Heart,
  Lock,
  MessageCircleHeart,
  ShieldCheck,
} from 'lucide-react';
import { AdminPresence, Language, PublicPageSettings } from '../types';
import { formatRelativeTime } from '../utils/formatters';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';

const HERO_IMAGE_URL = '/assets/aistudio/images__4__ab53df1c.jpeg';

interface LandingViewProps {
  settings: PublicPageSettings;
  adminOnline: boolean;
  adminPresence: AdminPresence | null;
  lang: Language;
  romanticMode?: boolean;
  onToggleLang: () => void;
  onOpenChatPopup: () => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  settings,
  adminOnline,
  adminPresence,
  lang,
  romanticMode = true,
  onToggleLang,
  onOpenChatPopup,
}) => {
  const [heroImgLoaded, setHeroImgLoaded] = useState(false);
  const [heroImgError, setHeroImgError] = useState(false);
  const [heroRetryCount, setHeroRetryCount] = useState(0);
  const heroImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const img = heroImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setHeroImgLoaded(true);
      setHeroImgError(false);
    }
  }, [heroRetryCount]);

  const effectiveHeroSrc =
    heroRetryCount > 0 ? `${HERO_IMAGE_URL}?retry=${heroRetryCount}` : HERO_IMAGE_URL;

  const isPersonaActive =
    settings.aiEnabled !== false &&
    (settings.aiMode === 'always' || (settings.aiMode === 'offline_only' && !adminOnline));
  const showOnline = adminOnline || isPersonaActive;

  const activeText = showOnline
    ? lang === 'bn'
      ? 'এখন অনলাইনে আছেন · একান্তে কথা বলার জন্য ফ্রি'
      : 'Online now · Free for a private talk'
    : adminPresence?.lastSeenAt
      ? lang === 'bn'
        ? `শেষ দেখা ${formatRelativeTime(adminPresence.lastSeenAt, lang)} আগে`
        : `Last seen ${formatRelativeTime(adminPresence.lastSeenAt, lang)} ago`
      : lang === 'bn'
        ? 'এখন একটু ব্যস্ত · মেসেজ দিয়ে রাখো'
        : 'Away for a moment · Leave a message';

  const heroGreetingQuote =
    lang === 'bn'
      ? settings.greetingMessage ||
        'অনেকক্ষণ ধরে একা একা বসে আছি... চলো একটু নিরিবিলি মনের কথা বলি?'
      : 'Sitting here quietly on my own... come keep me company for a little while?';

  const primaryGradient = romanticMode
    ? 'from-[#E11D48] via-[#DB2777] to-[#7C3AED]'
    : 'from-[#0084FF] via-[#4F46E5] to-[#7C3AED]';

  return (
    <div
      className={`min-h-screen flex flex-col ${
        romanticMode ? 'bg-[#FFF9FA] text-[#2D161E]' : 'bg-[#F0F2F5] text-[#050505]'
      }`}
    >
      {/* Strict 3-Zone Top Bar Contract */}
      <header
        className={`sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 sm:py-3.5 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#top"
            className={`inline-flex items-center gap-2.5 text-lg font-bold tracking-tight whitespace-nowrap shrink-0 font-display ${
              romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-8 h-8 rounded-full bg-gradient-to-tr ${primaryGradient} text-white inline-flex items-center justify-center shadow-xs shrink-0`}
            >
              <MessageCircleHeart className="w-4 h-4" />
            </span>
            <span>{settings.pageName}</span>
          </a>

          <nav
            className={`hidden md:flex items-center gap-6 text-sm font-medium ${
              romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
            }`}
          >
            <a
              href="#story"
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'একান্ত কথা' : 'Intimate Talk'}
            </a>
            <a
              href="#privacy"
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'গোপনীয়তা' : 'Privacy'}
            </a>
            <a
              href="#features"
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'সুবিধাসমূহ' : 'Moments'}
            </a>
            <a
              href="#invite"
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'দেখা ও আড্ডা' : 'Private Date'}
            </a>
            <button
              type="button"
              onClick={onToggleLang}
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'English' : 'বাংলা'}
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleLang}
              className={`md:hidden min-h-[40px] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                romanticMode
                  ? 'text-[#6D3B4B] hover:text-[#E11D48]'
                  : 'text-[#65676B] hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'EN' : 'বাংলা'}
            </button>
            <button
              type="button"
              onClick={onOpenChatPopup}
              className={`min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r ${primaryGradient} hover:opacity-95 rounded-full transition-opacity whitespace-nowrap shrink-0 cursor-pointer shadow-xs`}
            >
              {lang === 'bn' ? 'চ্যাট শুরু করো' : 'Chat Now'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1">
        {/* Hero Split Section */}
        <section id="story" className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-14 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            {/* Left Copy Column */}
            <div className="lg:col-span-6 flex flex-col justify-center">
              <div
                className={`flex items-center gap-2 text-xs font-semibold mb-3 ${
                  romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                }`}
              >
                <span>
                  {romanticMode
                    ? lang === 'bn'
                      ? 'রোমান্টিক মেসেঞ্জার চ্যাট'
                      : 'Romantic Messenger Chat'
                    : lang === 'bn'
                      ? 'প্রাইভেট মেসেঞ্জার চ্যাট'
                      : 'Private Messenger Chat'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{lang === 'bn' ? 'ঢাকা' : 'Dhaka'}</span>
                <span aria-hidden="true">·</span>
                <span>{lang === 'bn' ? 'টেক্সট, ভয়েস ও ভিডিও' : 'Text, Voice & Video'}</span>
              </div>

              <h1
                className={`text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-[1.18] font-display ${
                  romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                }`}
                style={{ textWrap: 'balance' }}
              >
                {lang === 'bn'
                  ? 'লুকোচুরি ছাড়াই একান্তে মন খুলে কিছু মিষ্টি গল্প করি চলো'
                  : 'Come Closer & Share Quiet Romantic Moments Just Between Us'}
              </h1>

              <p
                className={`mt-4 sm:mt-5 text-[15px] sm:text-base leading-relaxed max-w-xl ${
                  romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                }`}
              >
                {lang === 'bn'
                  ? settings.tagline ||
                    'সারাদিনের ব্যস্ততা শেষে একটু নিরিবিলি কথা, লাজুক খুনসুটি আর মনের গভীর অনুভূতিগুলো ভাগ করে নেওয়ার জন্য শুধু তোমার আর আমার একান্ত মেসেঞ্জার ঠিকানা।'
                  : 'Step into a quiet space made just for the two of us—soft whispers, heartfelt confessions, voice notes, and private moments completely unseen by anyone else.'}
              </p>

              <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-4">
                <button
                  type="button"
                  onClick={onOpenChatPopup}
                  className={`w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-gradient-to-r ${primaryGradient} hover:opacity-95 rounded-full shadow-md transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer`}
                >
                  <Heart className="w-4 h-4 fill-white/25 shrink-0" />
                  <span>
                    {lang === 'bn' ? 'এখনই একান্ত চ্যাট শুরু করো' : 'Start Private Chat Now'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
                <PWAInstallButton lang={lang} variant="primary" />
              </div>

              <div
                className={`mt-6 pt-5 border-t flex items-center gap-3 ${
                  romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
                }`}
              >
                <Avatar src={settings.adminAvatarURL} name={settings.pageName} size="md" online={showOnline} />
                <div className="min-w-0">
                  <p
                    className={`text-sm font-bold truncate ${
                      romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                    }`}
                  >
                    {settings.pageName}
                  </p>
                  <p
                    className={`text-xs truncate ${
                      romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                    }`}
                  >
                    {activeText}
                  </p>
                </div>
              </div>
            </div>

            {/* Right Romantic Portrait Showcase */}
            <div className="lg:col-span-6 flex">
              <div
                className={`relative w-full rounded-3xl overflow-hidden border shadow-lg h-[420px] sm:h-[490px] lg:h-[540px] ${
                  romanticMode
                    ? 'border-rose-200/80 bg-[#2D0A18]'
                    : 'border-[#E4E6EB] bg-[#0B162C]'
                }`}
              >
                {!heroImgError && !heroImgLoaded && (
                  <div
                    aria-hidden="true"
                    className={`absolute inset-0 animate-pulse ${
                      romanticMode
                        ? 'bg-gradient-to-br from-[#4C0519] via-[#881337] to-[#2D0A18]'
                        : 'bg-gradient-to-br from-[#0F2447] via-[#1D3557] to-[#0B162C]'
                    }`}
                  />
                )}
                {!heroImgError ? (
                  <img
                    ref={heroImgRef}
                    src={effectiveHeroSrc}
                    alt={
                      lang === 'bn'
                        ? `${settings.pageName} — একান্ত রোমান্টিক মুহূর্ত`
                        : `${settings.pageName} romantic portrait`
                    }
                    loading="eager"
                    decoding="async"
                    fetchPriority="high"
                    onLoad={() => {
                      setHeroImgLoaded(true);
                      setHeroImgError(false);
                    }}
                    onError={() => {
                      if (heroRetryCount < 1) {
                        setHeroRetryCount((prev) => prev + 1);
                      } else {
                        setHeroImgError(true);
                      }
                    }}
                    className={`w-full h-full object-cover object-top transition-opacity duration-300 ${
                      heroImgLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                ) : (
                  <div
                    className={`w-full h-full p-10 flex flex-col items-center justify-center text-center ${
                      romanticMode
                        ? 'bg-gradient-to-br from-[#4C0519] via-[#9F1239] to-[#2D0A18] text-rose-100'
                        : 'bg-gradient-to-br from-[#0F2447] via-[#1E3A8A] to-[#0B162C] text-blue-100'
                    }`}
                  >
                    <Heart
                      className={`w-10 h-10 mb-3 ${romanticMode ? 'text-rose-300' : 'text-blue-300'}`}
                    />
                    <p className="text-base font-semibold">{settings.pageName}</p>
                    <p
                      className={`text-xs mt-1 ${
                        romanticMode ? 'text-rose-200/85' : 'text-blue-200/80'
                      }`}
                    >
                      {settings.tagline}
                    </p>
                  </div>
                )}

                {/* Measured Gradient Scrim for >= 4.5:1 Contrast */}
                <div
                  aria-hidden="true"
                  className={`absolute inset-0 pointer-events-none bg-gradient-to-t ${
                    romanticMode
                      ? 'from-[#1F0712]/95 via-[#1F0712]/35 to-transparent'
                      : 'from-[#050A14]/95 via-[#050A14]/35 to-transparent'
                  }`}
                />

                {/* Intimate Quote & Direct Chat Invitation Overlay */}
                <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7 text-white">
                  <div
                    className={`flex items-center gap-2 text-xs mb-2 ${
                      romanticMode ? 'text-rose-200' : 'text-blue-200'
                    }`}
                  >
                    <span>{settings.pageName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{lang === 'bn' ? 'একান্ত বার্তা' : 'Personal Note'}</span>
                  </div>
                  <p className="text-sm sm:text-base text-white/95 leading-relaxed max-w-md">
                    “{heroGreetingQuote}”
                  </p>
                  <button
                    type="button"
                    onClick={onOpenChatPopup}
                    className={`mt-4 inline-flex items-center gap-2 text-xs font-semibold text-white underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      romanticMode ? 'hover:text-rose-200' : 'hover:text-blue-200'
                    }`}
                  >
                    <span>
                      {lang === 'bn' ? 'টুম্পাকে উত্তর দাও' : 'Reply to Tumpa now'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Asymmetric Romantic Story & Privacy Section */}
        <section
          id="features"
          className={`border-t bg-white ${romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'}`}
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
            <div className="max-w-2xl mb-8 sm:mb-10">
              <p
                className={`text-xs font-semibold mb-2 ${
                  romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                }`}
              >
                {lang === 'bn' ? 'নিরিবিলি ও নিরাপদ সম্পর্ক' : 'Quiet & Intimate Connection'}
              </p>
              <h2
                className={`text-2xl sm:text-3xl font-bold tracking-tight font-display ${
                  romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                }`}
                style={{ textWrap: 'balance' }}
              >
                {lang === 'bn'
                  ? 'কেন এই একান্ত ঠিকানা শুধু তোমার আর আমার জন্য'
                  : 'A Quiet Corner Built Only for the Two of Us'}
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
              {/* Featured Messenger Privacy Card (Col 7) */}
              <div
                id="privacy"
                className={`lg:col-span-7 rounded-3xl bg-gradient-to-br text-white p-6 sm:p-9 flex flex-col justify-between shadow-md ${
                  romanticMode
                    ? 'from-[#BE123C] via-[#DB2777] to-[#7C3AED]'
                    : 'from-[#0084FF] via-[#4F46E5] to-[#7C3AED]'
                }`}
              >
                <div>
                  <div
                    className={`flex items-center gap-2 text-xs mb-3 ${
                      romanticMode ? 'text-rose-100' : 'text-blue-100'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? '১০০% একান্ত ও গোপনীয় · সরাসরি ১-টু-১'
                        : '100% Private · Direct 1-on-1 Space'}
                    </span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-white tracking-tight font-display">
                    {lang === 'bn'
                      ? 'শুধু তোমার আর আমার নিভৃত আলাপ'
                      : 'Private Conversations Nobody Else Can See'}
                  </h3>
                  <p
                    className={`mt-3 text-sm sm:text-[15px] leading-relaxed max-w-xl ${
                      romanticMode ? 'text-rose-50/90' : 'text-blue-50/90'
                    }`}
                  >
                    {lang === 'bn'
                      ? 'এখানে অন্য কোনো ভিজিটর কখনোই তোমার প্রোফাইল, পরিচয় বা আমাদের কথোপকথন দেখতে পারবে না। মনের না বলা কথা, লাজুক খুনসুটি আর একান্ত অনুভূতিগুলো থাকবে পুরোপুরি আমাদের দুজনের মাঝে।'
                      : 'No other visitor can ever access your profile or read what we share. Confessions, sweet teasing, voice notes, and late-night thoughts stay strictly between us.'}
                  </p>
                </div>

                {/* Soft Whisper Preview Box */}
                <div className="mt-7 pt-6 border-t border-white/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p
                      className={`text-xs ${
                        romanticMode ? 'text-rose-100' : 'text-blue-100'
                      }`}
                    >
                      {lang === 'bn' ? 'মনের কথা বলার সময় হয়েছে' : 'Waiting for your message'}
                    </p>
                    <p className="text-sm font-medium text-white">
                      {lang === 'bn'
                        ? 'একটু সময় করে এসে আমার খোঁজ নেবে তো?'
                        : 'Won’t you come check on me for a minute?'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenChatPopup}
                    className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold bg-white rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
                      romanticMode
                        ? 'text-[#BE123C] hover:bg-rose-50'
                        : 'text-[#0084FF] hover:bg-[#EBF5FF]'
                    }`}
                  >
                    <span>{lang === 'bn' ? 'ভেতরে এসো' : 'Enter Chat'}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              </div>

              {/* Editorial Numbered List (Col 5) */}
              <div
                className={`lg:col-span-5 flex flex-col justify-center divide-y border rounded-3xl px-6 py-2 ${
                  romanticMode
                    ? 'divide-rose-100 border-rose-100 bg-[#FFF5F7]'
                    : 'divide-[#E4E6EB] border-[#E4E6EB] bg-[#F7F8FA]'
                }`}
              >
                <div className="py-5">
                  <h3
                    className={`text-base font-bold font-display ${
                      romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                    }`}
                  >
                    {lang === 'bn'
                      ? '০১. মিষ্টি হেয়ালি ও আদরের গল্প'
                      : '01. Sweet Teasing & Heartfelt Talks'}
                  </h3>
                  <p
                    className={`mt-1.5 text-sm leading-relaxed ${
                      romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                    }`}
                  >
                    {lang === 'bn'
                      ? 'সকাল-দুপুর কিংবা গভীর রাতের একাকিত্বে—মন খুলে ভালোবাসার কথা ও খোঁজখবর নেওয়া।'
                      : 'Morning hellos or quiet late-night chats—share everything on your mind without hesitation.'}
                  </p>
                </div>

                <div className="py-5">
                  <h3
                    className={`text-base font-bold font-display ${
                      romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                    }`}
                  >
                    {lang === 'bn'
                      ? '০২. ছবি, ভয়েস ও প্রাইভেট ভিডিও'
                      : '02. Voice Notes, Photos & Video'}
                  </h3>
                  <p
                    className={`mt-1.5 text-sm leading-relaxed ${
                      romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                    }`}
                  >
                    {lang === 'bn'
                      ? 'লেখার পাশাপাশি কণ্ঠের মায়া, সুন্দর ছবি আর একান্ত মুহূর্তগুলো সরাসরি চ্যাটেই শেয়ার করা যায়।'
                      : 'Go beyond plain text—share warm voice clips, personal photos, and private video moments.'}
                  </p>
                </div>

                <div className="py-5">
                  <h3
                    className={`text-base font-bold font-display ${
                      romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                    }`}
                  >
                    {lang === 'bn'
                      ? '০৩. সাথে সাথে রিপ্লাই ও অ্যালার্ট'
                      : '03. Instant Replies & Alerts'}
                  </h3>
                  <p
                    className={`mt-1.5 text-sm leading-relaxed ${
                      romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                    }`}
                  >
                    {lang === 'bn'
                      ? 'মেসেজ পাঠালেই দ্রুত উত্তর আর ফোনে নোটিফিকেশন, যেন কোনো মিষ্টি কথা মিস না হয়।'
                      : 'Get prompt responses and gentle alerts on your phone so no moment slips away.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Intimate Invitation Section */}
        <section
          id="invite"
          className={`border-t ${
            romanticMode
              ? 'border-rose-100 bg-[#FFF5F7]'
              : 'border-[#E4E6EB] bg-[#F0F2F5]'
          }`}
        >
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16 text-center">
            <p
              className={`text-xs font-semibold mb-2 ${
                romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'একান্ত নিমন্ত্রণ' : 'Personal Invitation'}
            </p>
            <h2
              className={`text-2xl sm:text-3xl font-bold tracking-tight font-display ${
                romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
              }`}
              style={{ textWrap: 'balance' }}
            >
              {lang === 'bn'
                ? 'অপেক্ষায় আছি তোমার... একটা মেসেজ দিয়ে দেখো না?'
                : 'Waiting Right Here for You... Say Hello?'}
            </h2>
            <p
              className={`mt-3 text-sm sm:text-base leading-relaxed max-w-xl mx-auto ${
                romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
              }`}
            >
              {lang === 'bn'
                ? 'অনেক কথা জমে আছে মনে। এক ক্লিকেই ভেতরে চলে এসো—চলো আজ মন খুলে দুজনে মিলে কথা বলি।'
                : 'So many thoughts waiting to be shared. Step inside in one tap and start talking privately right now.'}
            </p>
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={onOpenChatPopup}
                className={`min-h-[48px] inline-flex items-center justify-center gap-2.5 px-7 py-3 text-sm font-semibold text-white bg-gradient-to-r ${primaryGradient} hover:opacity-95 rounded-full shadow-md transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer`}
              >
                <MessageCircleHeart className="w-4 h-4 shrink-0" />
                <span>{lang === 'bn' ? 'এখনই কথা বলো' : 'Start Chatting Free'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer
        className={`border-t bg-white ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        <div
          className={`max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs ${
            romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
          }`}
        >
          <div className="flex items-center gap-2">
            <ShieldCheck
              className={`w-4 h-4 shrink-0 ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
            />
            <span>
              {settings.pageName} ·{' '}
              {lang === 'bn' ? 'নিরাপদ একান্ত ব্যক্তিগত চ্যাট' : 'Private 1-on-1 Messenger'}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleLang}
            className="hover:text-[#050505] hover:underline underline-offset-4 transition-colors cursor-pointer"
          >
            {lang === 'bn' ? 'Switch to English' : 'বাংলায় দেখুন'}
          </button>
        </div>
      </footer>

      {/* Floating Messenger Launcher Button */}
      <button
        type="button"
        onClick={onOpenChatPopup}
        className={`fixed bottom-safe right-4 sm:right-5 z-40 min-h-[46px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r ${primaryGradient} hover:opacity-95 rounded-full shadow-lg transition-transform hover:scale-[1.02] active:scale-[0.98] cursor-pointer`}
      >
        <MessageCircleHeart className="w-4 h-4 shrink-0" />
        <span className="whitespace-nowrap">{lang === 'bn' ? 'চ্যাট করো ফ্রি' : 'Chat Free'}</span>
      </button>
    </div>
  );
};
