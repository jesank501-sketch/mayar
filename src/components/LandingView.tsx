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
import {
  ADSTERRA_BANNERS,
  AdsterraBanner,
  AdsterraNativeBanner,
} from './AdsterraAds';
import { Avatar } from './Avatar';
import { PublicInfoSlug } from './PublicInfoPageView';
import { PWAInstallButton } from './PWAInstallButton';

const HERO_IMAGE_URL = '/assets/aistudio/images__4__ab53df1c.jpeg';

const GoogleMarkIcon: React.FC = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.22 7.24 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.02 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01C.37 7.45 0 8.88 0 10.37s.37 2.92 1.01 4.2l4.01-3.14z"
      transform="translate(0 1.3)"
    />
    <path
      fill="#EA4335"
      d="M12 4.83c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.24 0 3.05 2.78 1.01 6.83l4.01 3.14C6 6.02 8.75 4.83 12 4.83z"
    />
  </svg>
);

interface LandingViewProps {
  settings: PublicPageSettings;
  adminOnline: boolean;
  adminPresence: AdminPresence | null;
  lang: Language;
  romanticMode?: boolean;
  isSigningIn?: boolean;
  authError?: string | null;
  onToggleLang: () => void;
  onOpenChatPopup: () => void;
  onSignIn: () => void;
  onNavigatePage?: (page: PublicInfoSlug) => void;
  onOpenAdminLogin?: () => void;
  onBannerImpression?: () => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  settings,
  adminOnline,
  adminPresence,
  lang,
  romanticMode = true,
  isSigningIn = false,
  authError = null,
  onToggleLang,
  onOpenChatPopup,
  onSignIn,
  onNavigatePage,
  onOpenAdminLogin,
  onBannerImpression,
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
      : 'Ekhon online ache · Ekanto kotha bolar jonno free'
    : adminPresence?.lastSeenAt
      ? lang === 'bn'
        ? `শেষ দেখা ${formatRelativeTime(adminPresence.lastSeenAt, lang)} আগে`
        : `Shesh dekha ${formatRelativeTime(adminPresence.lastSeenAt, lang)} age`
      : lang === 'bn'
        ? 'এখন একটু ব্যস্ত · মেসেজ দিয়ে রাখো'
        : 'Ekhon ektu byasto · Message diye rakho';

  const heroGreetingQuote =
    lang === 'bn'
      ? settings.greetingMessage ||
        'অনেকক্ষণ ধরে একা একা বসে আছি... চলো একটু নিরিবিলি মনের কথা বলি?'
      : 'Onekkhon dhore eka eka bose achi... cholo ektu niribili moner kotha boli?';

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
              {lang === 'bn' ? 'একান্ত কথা' : 'Ekanto Kotha'}
            </a>
            <a
              href="#privacy"
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'গোপনীয়তা' : 'Goponiyota'}
            </a>
            <a
              href="#features"
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'সুবিধাসমূহ' : 'Subidhasomuho'}
            </a>
            <a
              href="#invite"
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'দেখা ও আড্ডা' : 'Dekha o Adda'}
            </a>
            <button
              type="button"
              onClick={onToggleLang}
              className={`hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                romanticMode ? 'hover:text-[#E11D48]' : 'hover:text-[#0084FF]'
              }`}
            >
              {lang === 'bn' ? 'Banglish' : 'বাংলা'}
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
              {lang === 'bn' ? 'Banglish' : 'বাংলা'}
            </button>
            <button
              type="button"
              onClick={onOpenChatPopup}
              className={`min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r ${primaryGradient} hover:opacity-95 rounded-full transition-opacity whitespace-nowrap shrink-0 cursor-pointer shadow-xs`}
            >
              {lang === 'bn' ? 'চ্যাট শুরু করো' : 'Chat Shuru Koro'}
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
                <span>{lang === 'bn' ? 'টেক্সট, ভয়েস ও ভিডিও' : 'Text, Voice o Video'}</span>
              </div>

              <h1
                className={`text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-[1.18] font-display ${
                  romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                }`}
                style={{ textWrap: 'balance' }}
              >
                {lang === 'bn' ? 'আমার হৃদয়ে প্রবেশ করো' : 'Amar Hridoye Probesh Koro'}
              </h1>

              <p
                className={`mt-4 sm:mt-5 text-[15px] sm:text-base leading-relaxed max-w-xl ${
                  romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                }`}
              >
                {lang === 'bn'
                  ? 'সারাদিনের ক্লান্তি ও কোলাহল ছেড়ে, যেখানে শুধু তোমার আর আমার নিঃশ্বাস, লাজুক খুনসুটি আর মনের গভীরের না বলা ভালোবাসার গল্পগুলো জমা থাকে—সেই নীরব হৃদয়ের দুয়ার আজ শুধু তোমারই জন্য খোলা।'
                  : 'Saradiner klanti ar kolahol chere, jekhane shudhu tomar ar amar moner kotha ar niribili adda joma thake—sei nirob hridoyer duar aj shudhu tomari jonno khola.'}
              </p>

              {authError && (
                <div
                  role="alert"
                  className="mt-4 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 leading-relaxed max-w-md"
                >
                  {authError}
                </div>
              )}

              <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-4">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className={`w-full sm:w-auto min-h-[50px] inline-flex items-center justify-center gap-3 px-6 py-3 text-sm font-semibold bg-white border hover:bg-[#FFF9FA] disabled:opacity-60 rounded-2xl shadow-sm hover:shadow-md transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer ${
                    romanticMode
                      ? 'text-[#2D161E] border-rose-200 hover:border-rose-300'
                      : 'text-[#050505] border-slate-300 hover:border-slate-400'
                  }`}
                >
                  <GoogleMarkIcon />
                  <span>
                    {isSigningIn
                      ? lang === 'bn'
                        ? 'প্রবেশ হচ্ছে...'
                        : 'Probesh hocche...'
                      : lang === 'bn'
                        ? 'Google দিয়ে সাইন ইন করো'
                        : 'Google diye Sign In koro'}
                  </span>
                  <ArrowRight
                    className={`w-4 h-4 shrink-0 ${
                      romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                    }`}
                  />
                </button>
                <PWAInstallButton lang={lang} variant="primary" />
                <button
                  type="button"
                  onClick={onOpenChatPopup}
                  className={`w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-2xl border transition-colors cursor-pointer ${
                    romanticMode
                      ? 'text-[#BE123C] bg-[#FFF5F7] border-rose-200 hover:bg-rose-100/70'
                      : 'text-[#0084FF] bg-blue-50 border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  <span>{lang === 'bn' ? 'নম্বর দিয়ে লগইন' : 'Number Diye Login'}</span>
                </button>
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
                        : `${settings.pageName} — ekanto romantic muhurto`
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
                    <span>{lang === 'bn' ? 'একান্ত বার্তা' : 'Ekanto Barta'}</span>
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
                      {lang === 'bn' ? 'টুম্পাকে উত্তর দাও' : 'Tumpa-ke uttor dao'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Non-Intrusive Responsive Display Ad Strip (300x250 Mobile / 728x90 Desktop) */}
        <section
          aria-label="Sponsored"
          className={`border-t ${
            romanticMode
              ? 'border-rose-100 bg-[#FFF5F7]/70'
              : 'border-[#E4E6EB] bg-white/70'
          }`}
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col items-center justify-center">
            <span className="text-[10px] uppercase tracking-wider text-[#8A8D91] mb-2">
              {lang === 'bn' ? 'স্পন্সরড' : 'Sponsored'}
            </span>
            <div className="flex md:hidden w-full justify-center">
              <AdsterraBanner
                bannerKey={ADSTERRA_BANNERS.BANNER_300x250.key}
                width={ADSTERRA_BANNERS.BANNER_300x250.width}
                height={ADSTERRA_BANNERS.BANNER_300x250.height}
                title="Sponsored 300x250"
                onImpression={onBannerImpression}
              />
            </div>
            <div className="hidden md:flex w-full justify-center">
              <AdsterraBanner
                bannerKey={ADSTERRA_BANNERS.BANNER_728x90.key}
                width={ADSTERRA_BANNERS.BANNER_728x90.width}
                height={ADSTERRA_BANNERS.BANNER_728x90.height}
                title="Sponsored 728x90"
                onImpression={onBannerImpression}
              />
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
                {lang === 'bn' ? 'নিরিবিলি ও নিরাপদ সম্পর্ক' : 'Niribili o Nirapod Somporko'}
              </p>
              <h2
                className={`text-2xl sm:text-3xl font-bold tracking-tight font-display ${
                  romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                }`}
                style={{ textWrap: 'balance' }}
              >
                {lang === 'bn'
                  ? 'কেন এই একান্ত ঠিকানা শুধু তোমার আর আমার জন্য'
                  : 'Keno Ei Ekanto Thikana Shudhu Tomar Ar Amar Jonno'}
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
                        : '100% Ekanto o Goponio · Sorasori 1-to-1'}
                    </span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-white tracking-tight font-display">
                    {lang === 'bn'
                      ? 'শুধু তোমার আর আমার নিভৃত আলাপ'
                      : 'Shudhu Tomar Ar Amar Nibhrito Alap'}
                  </h3>
                  <p
                    className={`mt-3 text-sm sm:text-[15px] leading-relaxed max-w-xl ${
                      romanticMode ? 'text-rose-50/90' : 'text-blue-50/90'
                    }`}
                  >
                    {lang === 'bn'
                      ? 'এখানে অন্য কোনো ভিজিটর কখনোই তোমার প্রোফাইল, পরিচয় বা আমাদের কথোপকথন দেখতে পারবে না। মনের না বলা কথা, লাজুক খুনসুটি আর একান্ত অনুভূতিগুলো থাকবে পুরোপুরি আমাদের দুজনের মাঝে।'
                      : 'Ekhane onno kono visitor kokhonoi tomar profile, porichoy ba amader kotha dekhte parbe na. Moner sob kotha thakbe ekdom amader dujoner majhe.'}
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
                      {lang === 'bn' ? 'মনের কথা বলার সময় হয়েছে' : 'Moner kotha bolar somoy hoyeche'}
                    </p>
                    <p className="text-sm font-medium text-white">
                      {lang === 'bn'
                        ? 'একটু সময় করে এসে আমার খোঁজ নেবে তো?'
                        : 'Ektu somoy kore ese amar khoj nebe to?'}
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
                    <span>{lang === 'bn' ? 'ভেতরে এসো' : 'Vhetore Eso'}</span>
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
                      : '01. Misti Adda o Moner Golpo'}
                  </h3>
                  <p
                    className={`mt-1.5 text-sm leading-relaxed ${
                      romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                    }`}
                  >
                    {lang === 'bn'
                      ? 'সকাল-দুপুর কিংবা গভীর রাতের একাকিত্বে—মন খুলে ভালোবাসার কথা ও খোঁজখবর নেওয়া।'
                      : 'Sokal-dupur kimba gobhir rater ekakitte—mon khule kotha bola o khojkhobor neya.'}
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
                      : '02. Chobi, Voice o Private Video'}
                  </h3>
                  <p
                    className={`mt-1.5 text-sm leading-relaxed ${
                      romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                    }`}
                  >
                    {lang === 'bn'
                      ? 'লেখার পাশাপাশি কণ্ঠের মায়া, সুন্দর ছবি আর একান্ত মুহূর্তগুলো সরাসরি চ্যাটেই শেয়ার করা যায়।'
                      : 'Lekhar pasapasi voice note, sundor chobi ar private video sorasori chat-ei share kora jay.'}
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
                      : '03. Sathe Sathe Reply o Alert'}
                  </h3>
                  <p
                    className={`mt-1.5 text-sm leading-relaxed ${
                      romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                    }`}
                  >
                    {lang === 'bn'
                      ? 'মেসেজ পাঠালেই দ্রুত উত্তর আর ফোনে নোটিফিকেশন, যেন কোনো মিষ্টি কথা মিস না হয়।'
                      : 'Message pathalei druto uttor ar phone-e notification, jeno kono kotha miss na hoy.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Clean Native Banner Placement */}
        <section
          aria-label="Sponsored"
          className={`border-t bg-white ${romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'}`}
        >
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col items-center">
            <span className="text-[10px] uppercase tracking-wider text-[#8A8D91] mb-2">
              {lang === 'bn' ? 'স্পন্সরড' : 'Sponsored'}
            </span>
            <AdsterraNativeBanner />
          </div>
        </section>

        {/* SEO FAQ Section */}
        <section
          id="faq"
          className={`border-t bg-white ${romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'}`}
        >
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
            <div className="max-w-2xl mb-6">
              <p
                className={`text-xs font-semibold mb-1.5 ${
                  romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                }`}
              >
                {lang === 'bn' ? 'সাধারণ জিজ্ঞাসা' : 'Sadharon Jiggasa'}
              </p>
              <h2
                className={`text-xl sm:text-2xl font-bold tracking-tight font-display ${
                  romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                }`}
              >
                {lang === 'bn'
                  ? `${settings.pageName} একান্ত চ্যাট সম্পর্কে কিছু প্রশ্ন`
                  : `${settings.pageName} Ekanto Chat Somporke Kichu Proshno`}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <article
                className={`rounded-2xl border p-4 sm:p-5 ${
                  romanticMode
                    ? 'border-rose-100 bg-[#FFF9FA]'
                    : 'border-[#E4E6EB] bg-[#F7F8FA]'
                }`}
              >
                <h3
                  className={`text-sm font-bold mb-1.5 ${
                    romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                  }`}
                >
                  {lang === 'bn'
                    ? `${settings.pageName}-এর সাথে চ্যাট কি সম্পূর্ণ গোপনীয়?`
                    : `${settings.pageName}-er sathe chat ki sompurno goponio?`}
                </h3>
                <p
                  className={`text-xs sm:text-sm leading-relaxed ${
                    romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                  }`}
                >
                  {lang === 'bn'
                    ? 'হ্যাঁ, এটি সম্পূর্ণ ১-টু-১ ব্যক্তিগত মেসেঞ্জার চ্যাট। আপনার পরিচয়, প্রোফাইল ও কথোপকথন অন্য কোনো ভিজিটর কখনোই দেখতে পারে না।'
                    : 'Hyan, eti sompurno 1-to-1 private messenger chat. Apnar porichoy, profile ba kotha onno kono visitor kokhonoi dekhte pare na.'}
                </p>
              </article>

              <article
                className={`rounded-2xl border p-4 sm:p-5 ${
                  romanticMode
                    ? 'border-rose-100 bg-[#FFF9FA]'
                    : 'border-[#E4E6EB] bg-[#F7F8FA]'
                }`}
              >
                <h3
                  className={`text-sm font-bold mb-1.5 ${
                    romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                  }`}
                >
                  {lang === 'bn'
                    ? 'এখানে কি ফ্রি চ্যাট ও ভয়েস মেসেজ পাঠানো যায়?'
                    : 'Ekhane ki free chat o voice pathano jay?'}
                </h3>
                <p
                  className={`text-xs sm:text-sm leading-relaxed ${
                    romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                  }`}
                >
                  {lang === 'bn'
                    ? 'হ্যাঁ, কোনো চার্জ ছাড়াই সরাসরি টেক্সট মেসেজ, ভয়েস নোট, ছবি এবং প্রাইভেট ভিডিও শেয়ার করতে পারবেন।'
                    : 'Hyan, kono charge charai text message, voice note, chobi ebong private video share korte parben.'}
                </p>
              </article>

              <article
                className={`rounded-2xl border p-4 sm:p-5 ${
                  romanticMode
                    ? 'border-rose-100 bg-[#FFF9FA]'
                    : 'border-[#E4E6EB] bg-[#F7F8FA]'
                }`}
              >
                <h3
                  className={`text-sm font-bold mb-1.5 ${
                    romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                  }`}
                >
                  {lang === 'bn'
                    ? 'মেসেজ দিলে কত দ্রুত উত্তর পাওয়া যায়?'
                    : 'Message dile koto druto uttor pawa jay?'}
                </h3>
                <p
                  className={`text-xs sm:text-sm leading-relaxed ${
                    romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
                  }`}
                >
                  {lang === 'bn'
                    ? 'মেসেজ পাঠানোর কয়েক সেকেন্ডের মধ্যেই রিয়েল-টাইম উত্তর এবং মোবাইলে অ্যালার্ট পাওয়া যায়।'
                    : 'Message pathanor kichu somoyer moddhei real-time uttor ebong mobile-e alert pawa jay.'}
                </p>
              </article>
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
              {lang === 'bn' ? 'একান্ত নিমন্ত্রণ' : 'Ekanto Nimontron'}
            </p>
            <h2
              className={`text-2xl sm:text-3xl font-bold tracking-tight font-display ${
                romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
              }`}
              style={{ textWrap: 'balance' }}
            >
              {lang === 'bn'
                ? 'অপেক্ষায় আছি তোমার... একটা মেসেজ দিয়ে দেখো না?'
                : 'Opekkhay achi tomar... ekta message diye dekho na?'}
            </h2>
            <p
              className={`mt-3 text-sm sm:text-base leading-relaxed max-w-xl mx-auto ${
                romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
              }`}
            >
              {lang === 'bn'
                ? 'অনেক কথা জমে আছে মনে। এক ক্লিকেই ভেতরে চলে এসো—চলো আজ মন খুলে দুজনে মিলে কথা বলি।'
                : 'Onek kotha jome ache mone. Ek click-ei vhetore chole eso—cholo aj mon khule dujone kotha boli.'}
            </p>
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={onSignIn}
                disabled={isSigningIn}
                className={`min-h-[50px] inline-flex items-center justify-center gap-3 px-7 py-3 text-sm font-semibold bg-white border hover:bg-[#FFF9FA] disabled:opacity-60 rounded-2xl shadow-sm hover:shadow-md transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer ${
                  romanticMode
                    ? 'text-[#2D161E] border-rose-200 hover:border-rose-300'
                    : 'text-[#050505] border-slate-300 hover:border-slate-400'
                }`}
              >
                <GoogleMarkIcon />
                <span>
                  {isSigningIn
                    ? lang === 'bn'
                      ? 'প্রবেশ হচ্ছে...'
                      : 'Probesh hocche...'
                    : lang === 'bn'
                      ? 'Google দিয়ে সাইন ইন করো'
                      : 'Google diye Sign In koro'}
                </span>
                <ArrowRight
                  className={`w-4 h-4 shrink-0 ${
                    romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer with Crawlable Info & Legal Links */}
      <footer
        className={`border-t bg-white ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        <div
          className={`max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-4 text-xs ${
            romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
          }`}
        >
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className={`w-4 h-4 shrink-0 ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
              />
              <span>
                {settings.pageName} ·{' '}
                {lang === 'bn' ? 'নিরাপদ একান্ত ব্যক্তিগত চ্যাট' : 'Nirapod Ekanto 1-to-1 Chat'}
              </span>
            </div>
            <nav aria-label="Legal and Info Links" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 font-medium">
              <a
                href="/about-us"
                onClick={(e) => {
                  if (onNavigatePage) {
                    e.preventDefault();
                    onNavigatePage('about-us');
                  }
                }}
                className="hover:text-[#050505] hover:underline underline-offset-4 transition-colors"
              >
                {lang === 'bn' ? 'About Us (আমাদের সম্পর্কে)' : 'About Us'}
              </a>
              <a
                href="/contact-us"
                onClick={(e) => {
                  if (onNavigatePage) {
                    e.preventDefault();
                    onNavigatePage('contact-us');
                  }
                }}
                className="hover:text-[#050505] hover:underline underline-offset-4 transition-colors"
              >
                {lang === 'bn' ? 'Contact Us (যোগাযোগ)' : 'Contact Us'}
              </a>
              <a
                href="/privacy-policy"
                onClick={(e) => {
                  if (onNavigatePage) {
                    e.preventDefault();
                    onNavigatePage('privacy-policy');
                  }
                }}
                className="hover:text-[#050505] hover:underline underline-offset-4 transition-colors"
              >
                {lang === 'bn' ? 'Privacy Policy (গোপনীয়তা নীতি)' : 'Privacy Policy'}
              </a>
              <a
                href="/disclaimer"
                onClick={(e) => {
                  if (onNavigatePage) {
                    e.preventDefault();
                    onNavigatePage('disclaimer');
                  }
                }}
                className="hover:text-[#050505] hover:underline underline-offset-4 transition-colors"
              >
                {lang === 'bn' ? 'Disclaimer (ডিসক্লেইমার)' : 'Disclaimer'}
              </a>
            </nav>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={onToggleLang}
                className="hover:text-[#050505] hover:underline underline-offset-4 transition-colors cursor-pointer"
              >
                {lang === 'bn' ? 'Banglish-এ দেখুন' : 'বাংলায় দেখুন'}
              </button>
              {onOpenAdminLogin && (
                <button
                  type="button"
                  onClick={onOpenAdminLogin}
                  className="text-[#8A8D91] hover:text-[#050505] hover:underline underline-offset-4 transition-colors cursor-pointer"
                >
                  {lang === 'bn' ? 'অ্যাডমিন প্যানেল' : 'Admin Login'}
                </button>
              )}
            </div>
          </div>
        </div>
      </footer>

      {/* Floating Messenger Launcher Button */}
      <button
        type="button"
        onClick={onOpenChatPopup}
        className={`fixed bottom-safe right-4 sm:right-5 z-40 min-h-[46px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r ${primaryGradient} hover:opacity-95 rounded-full shadow-lg transition-transform hover:scale-[1.02] active:scale-[0.98] cursor-pointer`}
      >
        <MessageCircleHeart className="w-4 h-4 shrink-0" />
        <span className="whitespace-nowrap">{lang === 'bn' ? 'চ্যাট করো ফ্রি' : 'Chat Koro Free'}</span>
      </button>
    </div>
  );
};
