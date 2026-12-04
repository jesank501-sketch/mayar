import React from 'react';
import {
  ArrowLeft,
  Globe,
  Info,
  Mail,
  MessageCircleHeart,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Language, PublicPageSettings } from '../types';

export type PublicInfoSlug =
  | 'about-us'
  | 'contact-us'
  | 'privacy-policy'
  | 'disclaimer';

export function resolvePublicPageFromPath(pathname: string): 'home' | PublicInfoSlug {
  const clean = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  if (clean === '/about' || clean === '/about-us') return 'about-us';
  if (clean === '/contact' || clean === '/contact-us') return 'contact-us';
  if (clean === '/privacy' || clean === '/privacy-policy') return 'privacy-policy';
  if (clean === '/disclaimer') return 'disclaimer';
  return 'home';
}

interface PublicInfoPageViewProps {
  page: PublicInfoSlug;
  settings: PublicPageSettings;
  lang: Language;
  romanticMode?: boolean;
  onNavigatePage: (target: 'home' | PublicInfoSlug) => void;
  onOpenChatPopup: () => void;
  onToggleLang: () => void;
  onOpenAdminLogin?: () => void;
}

const PAGE_LINKS: Array<{
  slug: PublicInfoSlug;
  href: string;
  titleBn: string;
  titleBanglish: string;
  icon: React.ReactNode;
}> = [
  {
    slug: 'about-us',
    href: '/about-us',
    titleBn: 'About Us (আমাদের সম্পর্কে)',
    titleBanglish: 'About Us (Amader Somporke)',
    icon: <Info className="w-4 h-4 shrink-0" />,
  },
  {
    slug: 'contact-us',
    href: '/contact-us',
    titleBn: 'Contact Us (যোগাযোগ)',
    titleBanglish: 'Contact Us (Jogajog)',
    icon: <Mail className="w-4 h-4 shrink-0" />,
  },
  {
    slug: 'privacy-policy',
    href: '/privacy-policy',
    titleBn: 'Privacy Policy (গোপনীয়তা নীতি)',
    titleBanglish: 'Privacy Policy (Goponiyota Niti)',
    icon: <ShieldCheck className="w-4 h-4 shrink-0" />,
  },
  {
    slug: 'disclaimer',
    href: '/disclaimer',
    titleBn: 'Disclaimer (ডিসক্লেইমার)',
    titleBanglish: 'Disclaimer (Sotorkota)',
    icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
  },
];

export const PublicInfoPageView: React.FC<PublicInfoPageViewProps> = ({
  page,
  settings,
  lang,
  romanticMode = true,
  onNavigatePage,
  onOpenChatPopup,
  onToggleLang,
  onOpenAdminLogin,
}) => {
  const brandName = settings.pageName?.trim() || 'টুম্পা খাতুন';
  const primaryGradient = romanticMode
    ? 'from-[#E11D48] via-[#DB2777] to-[#7C3AED]'
    : 'from-[#0084FF] via-[#4F46E5] to-[#7C3AED]';

  const handleNavClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    target: 'home' | PublicInfoSlug,
  ) => {
    e.preventDefault();
    onNavigatePage(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div
      className={`min-h-screen flex flex-col ${
        romanticMode ? 'bg-[#FFF9FA] text-[#2D161E]' : 'bg-[#F0F2F5] text-[#050505]'
      }`}
    >
      {/* Header */}
      <header
        className={`sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <a
            href="/"
            onClick={(e) => handleNavClick(e, 'home')}
            className={`inline-flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 font-display ${
              romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-8 h-8 rounded-full bg-gradient-to-tr ${primaryGradient} text-white inline-flex items-center justify-center shadow-xs shrink-0`}
            >
              <MessageCircleHeart className="w-4 h-4" />
            </span>
            <span>{brandName}</span>
          </a>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-full transition-colors cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'Banglish' : 'বাংলা'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNavigatePage('home');
                onOpenChatPopup();
              }}
              className={`min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-gradient-to-r ${primaryGradient} hover:opacity-95 rounded-full transition-opacity cursor-pointer shadow-xs`}
            >
              {lang === 'bn' ? 'চ্যাট শুরু করো' : 'Chat Shuru Koro'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <a
            href="/"
            onClick={(e) => handleNavClick(e, 'home')}
            className={`inline-flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-xl border bg-white hover:bg-slate-50 transition-colors ${
              romanticMode ? 'border-rose-200 text-[#BE123C]' : 'border-slate-200 text-[#0084FF]'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'হোম পেজে ফিরুন' : 'Home Page-e Firun'}</span>
          </a>

          <nav aria-label="Information pages" className="flex flex-wrap items-center gap-2">
            {PAGE_LINKS.map((item) => {
              const active = page === item.slug;
              return (
                <a
                  key={item.slug}
                  href={item.href}
                  onClick={(e) => handleNavClick(e, item.slug)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors ${
                    active
                      ? romanticMode
                        ? 'bg-[#BE123C] text-white border-[#BE123C]'
                        : 'bg-[#0084FF] text-white border-[#0084FF]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {item.icon}
                  <span>{lang === 'bn' ? item.titleBn : item.titleBanglish}</span>
                </a>
              );
            })}
          </nav>
        </div>

        <article
          className={`bg-white rounded-3xl border p-6 sm:p-10 shadow-xs space-y-6 leading-relaxed ${
            romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
          }`}
        >
          {page === 'about-us' && (
            <>
              <header className="space-y-2 border-b border-slate-100 pb-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-rose-600">
                  About Us · tumpa.online
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold font-display">
                  {lang === 'bn'
                    ? `About Us — আমাদের সম্পর্কে (${brandName} · BartaConnect)`
                    : `About Us — Amader Somporke (${brandName} · BartaConnect)`}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500">
                  {lang === 'bn'
                    ? '১-টু-১ ব্যক্তিগত মেসেঞ্জার চ্যাট, বাংলা ও বাংলিশ আড্ডা প্ল্যাটফর্ম'
                    : '1-to-1 Personal Messenger Chat, Bangla o Banglish Adda Platform'}
                </p>
              </header>

              <div className="space-y-4 text-sm sm:text-[15px] text-slate-700">
                <p>
                  {lang === 'bn'
                    ? `${brandName} (BartaConnect · tumpa.online) একটি আধুনিক ও গোপনীয় বাংলা এবং বাংলিশ ব্যক্তিগত চ্যাট প্ল্যাটফর্ম। দিনের ব্যস্ততা ও একাকীত্ব কাটিয়ে মন খুলে স্বাভাবিক, আন্তরিক ও রোমান্টিক গল্প করার জন্য এই প্ল্যাটফর্মটি তৈরি করা হয়েছে।`
                    : `${brandName} (BartaConnect · tumpa.online) ekti adhunik o goponio Bangla ebong Banglish private chat platform. Diner byastota o ekakitto katiye mon khule shahoj, antorik o romantic golpo korar jonno ei platform-ti toiri kora hoyeche.`}
                </p>

                <h2 className="text-lg font-bold text-slate-900 pt-2">
                  {lang === 'bn' ? 'আমাদের মূল বৈশিষ্ট্যসমূহ' : 'Amader Mul Boishishtho'}
                </h2>
                <ul className="list-disc pl-5 space-y-2">
                  <li>
                    {lang === 'bn'
                      ? 'একাধিক আলাদা পরিচিতি ও প্রোফাইল (যেমন: টুম্পা, সাদিয়া, নুসরাত, মেহজাবীন)—প্রত্যেকের নিজস্ব স্বভাব, গল্প এবং আলাদা চ্যাট থ্রেড রয়েছে।'
                      : 'Ekadhik alada porichoy o profile (jemon: Tumpa, Sadia, Nusrat, Mehjabin)—protteker nijosswo swobhab, golpo ebong alada chat thread royeche.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? '১০০% ব্যক্তিগত ১-টু-১ চ্যাট রুম—অন্য কোনো ভিজিটর কখনোই আপনার নাম, ছবি, ইমেইল বা কথোপকথন দেখতে পারে না।'
                      : '100% private 1-to-1 chat room—onno kono visitor kokhonoi apnar nam, chobi, email ba kothopokothon dekhte pare na.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? 'বাংলা ও বাংলিশ (Banglish) উভয় ভাষায় সহজ টেক্সট, ভয়েস মেসেজ, ছবি এবং প্রাইভেট ভিডিও আদান-প্রদান ও তাৎক্ষণিক রিপ্লাই সুবিধা।'
                      : 'Bangla o Banglish ubhoy bhashay sohoj text, voice message, chobi ebong private video share o tatkhonik reply subidha.'}
                  </li>
                </ul>

                <h2 className="text-lg font-bold text-slate-900 pt-2">
                  {lang === 'bn' ? 'আমাদের লক্ষ্য' : 'Amader Lokkho'}
                </h2>
                <p>
                  {lang === 'bn'
                    ? 'আমরা ব্যবহারকারীদের জন্য দ্রুত, নিরাপদ ও মোবাইল-বান্ধব মেসেঞ্জার অভিজ্ঞতা নিশ্চিত করতে প্রতিশ্রুতিবদ্ধ, যাতে প্রতিটি ব্যবহারকারী নির্ভয়ে ও স্বাচ্ছন্দ্যে সময় কাটাতে পারেন।'
                    : 'Amra user-der jonno druto, nirapod o mobile-friendly messenger obhiggota nischit korte protishrutiboddho.'}
                </p>
              </div>
            </>
          )}

          {page === 'contact-us' && (
            <>
              <header className="space-y-2 border-b border-slate-100 pb-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-rose-600">
                  Contact Us · tumpa.online
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold font-display">
                  {lang === 'bn'
                    ? `Contact Us — যোগাযোগ করুন (${brandName})`
                    : `Contact Us — Jogajog Korun (${brandName})`}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500">
                  {lang === 'bn'
                    ? 'অ্যাকাউন্ট সহায়তা, প্রাইভেসি অনুরোধ বা যেকোনো মতামতের জন্য সরাসরি যোগাযোগ করুন।'
                    : 'Account sohayota, privacy request ba jekono motamoter jonno sorasori jogajog korun.'}
                </p>
              </header>

              <div className="space-y-5 text-sm sm:text-[15px] text-slate-700">
                <p>
                  {lang === 'bn'
                    ? 'আমাদের ওয়েবসাইট, আপনার অ্যাকাউন্ট, প্রিমিয়াম ফিচার, বিজ্ঞাপন কিংবা ডেটা অপসারণ সংক্রান্ত যেকোনো প্রশ্ন থাকলে নিচের মাধ্যমে আমাদের সাথে যোগাযোগ করতে পারেন:'
                    : 'Amader website, apnar account, premium feature, ads ba data delete songkranto jekono proshno thakle nicher madhyome amader sathe jogajog korte paren:'}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {lang === 'bn' ? 'অফিসিয়াল ইমেইল (Support Email)' : 'Official Email'}
                    </p>
                    <a
                      href="mailto:jesank501@gmail.com"
                      className="text-sm font-bold text-rose-700 hover:underline break-all"
                    >
                      jesank501@gmail.com
                    </a>
                    <p className="text-xs text-slate-500">
                      {lang === 'bn'
                        ? 'সাধারণত ২৪ ঘণ্টার মধ্যে ইমেইলের উত্তর দেওয়া হয়।'
                        : 'Sadharonoto 24 ghontar moddhe email-er uttor dewa hoy.'}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {lang === 'bn' ? 'ওয়েবসাইট ও অবস্থান' : 'Website & Location'}
                    </p>
                    <p className="text-sm font-bold text-slate-900">
                      https://tumpa.online
                    </p>
                    <p className="text-xs text-slate-500">
                      {lang === 'bn'
                        ? 'ঢাকা, বাংলাদেশ · প্রতিদিন ২৪ ঘণ্টা অনলাইন সাপোর্ট'
                        : 'Dhaka, Bangladesh · Protidin 24 ghonta online support'}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-rose-100 bg-rose-50/50 p-4 space-y-2">
                  <p className="text-xs font-bold text-rose-900">
                    {lang === 'bn'
                      ? 'ডাইরেক্ট চ্যাট সাপোর্ট'
                      : 'Direct Chat Support'}
                  </p>
                  <p className="text-xs text-slate-600">
                    {lang === 'bn'
                      ? 'অ্যাকাউন্টে সাইন ইন করে সরাসরি ইনবক্স থেকেও আপনার যেকোনো বার্তা বা সমস্যা জানাতে পারবেন।'
                      : 'Account-e sign in kore sorasori inbox thekeo apnar jekono barta ba somossa janate parben.'}
                  </p>
                  <a
                    href="mailto:jesank501@gmail.com?subject=BartaConnect%20Support%20Inquiry"
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'ইমেইল পাঠান' : 'Email Pathan'}</span>
                  </a>
                </div>
              </div>
            </>
          )}

          {page === 'privacy-policy' && (
            <>
              <header className="space-y-2 border-b border-slate-100 pb-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-rose-600">
                  Privacy Policy · tumpa.online
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold font-display">
                  {lang === 'bn'
                    ? `Privacy Policy — গোপনীয়তা নীতি (${brandName})`
                    : `Privacy Policy — Goponiyota Niti (${brandName})`}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500">
                  {lang === 'bn'
                    ? 'সর্বশেষ হালনাগাদ: ডিসেম্বর ২০২৬ · আপনার ব্যক্তিগত তথ্যের সুরক্ষা আমাদের অগ্রাধিকার'
                    : 'Last Updated: December 2026 · Apnar personal tothyer surokkha amader priority'}
                </p>
              </header>

              <div className="space-y-4 text-sm sm:text-[15px] text-slate-700">
                <p>
                  {lang === 'bn'
                    ? `${brandName} (tumpa.online) ব্যবহারকারীদের ব্যক্তিগত গোপনীয়তাকে সর্বোচ্চ গুরুত্ব দেয়। এই Privacy Policy-তে আমরা কীভাবে আপনার তথ্য সংগ্রহ, ব্যবহার ও সুরক্ষিত রাখি তা স্পষ্টভাবে বর্ণনা করা হয়েছে।`
                    : `${brandName} (tumpa.online) user-der goponiyotake sorbocco guruttwor sathe dekhe. Ei Privacy Policy-te amra kibhabe tothyo songroho o surokkhito rakhi ta bornona kora hoyeche.`}
                </p>

                <h2 className="text-base sm:text-lg font-bold text-slate-900 pt-1">
                  {lang === 'bn' ? '১. আমরা যে তথ্য সংগ্রহ করি' : '1. Amra Je Tothyo Songroho Kori'}
                </h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    {lang === 'bn'
                      ? 'লগইন তথ্য: Google Sign-In বা মোবাইল নম্বর দিয়ে লগইন করলে আপনার নাম, ইমেইল/নম্বর এবং প্রোফাইল ছবি নিরাপদ Firebase Authentication-এর মাধ্যমে যাচাই করা হয়।'
                      : 'Login data: Google Sign-In ba mobile number diye login korle apnar nam, email/number o profile photo Firebase Auth diye jachai hoy.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? 'চ্যাট ও মিডিয়া: আপনার পাঠানো মেসেজ, ভয়েস নোট ও ছবি শুধুমাত্র আপনার নিজস্ব ১-টু-১ প্রাইভেট থ্রেডে সংরক্ষিত থাকে। চ্যাটের ভেতর আপনি নিজে নাম না জানালে আপনার জিমেইলের নাম গোপন রাখা হয়।'
                      : 'Chat o media: Apnar pathano message, voice o chobi shudhu apnar nijosswo 1-to-1 private thread-e thake.'}
                  </li>
                </ul>

                <h2 className="text-base sm:text-lg font-bold text-slate-900 pt-1">
                  {lang === 'bn' ? '২. ডেটা নিরাপত্তা ও শেয়ারিং' : '2. Data Security & Sharing'}
                </h2>
                <p>
                  {lang === 'bn'
                    ? 'একজন ইউজারের ব্যক্তিগত তথ্য, ইমেইল বা চ্যাট হিস্ট্রি অন্য কোনো সাধারণ ভিজিটর দেখতে পারে না এবং আমরা আপনার ব্যক্তিগত ডেটা কখনোই বিক্রি করি না।'
                    : 'Ekjon user-er personal tothyo, email ba chat history onno kono visitor dekhte pare na ebong amra kokhonoi user data bikri kori na.'}
                </p>

                <h2 className="text-base sm:text-lg font-bold text-slate-900 pt-1">
                  {lang === 'bn'
                    ? '৩. কুকিজ ও থার্ড-পার্টি বিজ্ঞাপন'
                    : '3. Cookies & Third-Party Ads'}
                </h2>
                <p>
                  {lang === 'bn'
                    ? 'সাইট সচল রাখা এবং সার্চ ইনডেক্সিং ও স্পন্সরড বিজ্ঞাপন প্রদর্শনের জন্য স্ট্যান্ডার্ড ব্রাউজার স্টোরেজ বা থার্ড-পার্টি অ্যাড নেটওয়ার্ক কুকি ব্যবহার হতে পারে। ব্রাউজার সেটিংস থেকে আপনি যেকোনো সময় কুকি নিয়ন্ত্রণ করতে পারবেন।'
                    : 'Site chalanor jonno standard browser storage ba third-party ad network cookie byabohar hote pare ja apni browser settings theke control korte parben.'}
                </p>

                <h2 className="text-base sm:text-lg font-bold text-slate-900 pt-1">
                  {lang === 'bn' ? '৪. ডেটা মুছে ফেলার অনুরোধ' : '4. Account & Data Deletion'}
                </h2>
                <p>
                  {lang === 'bn'
                    ? 'আপনি যেকোনো সময় আপনার অ্যাকাউন্ট বা চ্যাট ডেটা মুছে ফেলতে চাইলে jesank501@gmail.com ঠিকানায় ইমেইল করুন।'
                    : 'Apni jekono somoy apnar account ba chat data delete korte chaile jesank501@gmail.com-e email korun.'}
                </p>
              </div>
            </>
          )}

          {page === 'disclaimer' && (
            <>
              <header className="space-y-2 border-b border-slate-100 pb-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-rose-600">
                  Disclaimer · tumpa.online
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold font-display">
                  {lang === 'bn'
                    ? `Disclaimer — ডিসক্লেইমার ও শর্তাবলি (${brandName})`
                    : `Disclaimer — Sotorkota o Shortaboli (${brandName})`}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500">
                  {lang === 'bn'
                    ? '১৮+ প্রাপ্তবয়স্ক বিনোদন ও ভার্চুয়াল সোশ্যাল চ্যাট সংক্রান্ত গুরুত্বপূর্ণ ঘোষণা'
                    : '18+ Adult Entertainment o Virtual Social Chat Songkranto Ghoshona'}
                </p>
              </header>

              <div className="space-y-4 text-sm sm:text-[15px] text-slate-700">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {lang === 'bn' ? '১. ১৮+ বয়সসীমা ও বিনোদন প্ল্যাটফর্ম' : '1. 18+ Age Requirement'}
                </h2>
                <p>
                  {lang === 'bn'
                    ? `${brandName} (tumpa.online) শুধুমাত্র ১৮ বছর বা তার বেশি বয়সী প্রাপ্তবয়স্ক ব্যবহারকারীদের সামাজিক ও বিনোদনমূলক ডেটিং কথোপকথনের জন্য নির্মিত। ১৮ বছরের কম বয়সী কারো জন্য এই সাইট ব্যবহার অনুমোদিত নয়।`
                    : `${brandName} (tumpa.online) shudhumatro 18+ praptoboyoshko user-der social o binodonmulok dating chat-er jonno toiri.`}
                </p>

                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {lang === 'bn'
                    ? '২. স্বয়ংক্রিয় ও সহায়ক চ্যাট পারসোনা ঘোষণা'
                    : '2. AI-Assisted Companion Persona Notice'}
                </h2>
                <p>
                  {lang === 'bn'
                    ? 'এই প্ল্যাটফর্মের প্রোফাইলগুলো ও কথোপকথনের অনেক অংশ ভার্চুয়াল কম্প্যানিয়ন ও AI-সহায়ক সিস্টেমের মাধ্যমে পরিচালিত হতে পারে, যা শুধুমাত্র বিনোদন ও মন হালকা করার উদ্দেশ্যে তৈরি।'
                    : 'Ei platform-er profile o chat-er onek ongsho virtual companion o AI-assisted system-er madhyome porichalito hote pare, ja shudhumatro binodon o golpor uddeshye toiri.'}
                </p>

                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {lang === 'bn'
                    ? '৩. ব্যক্তিগত সতর্কতা ও বহিরাগত লিংক'
                    : '3. Personal Safety & External Links'}
                </h2>
                <p>
                  {lang === 'bn'
                    ? 'ব্যবহারকারীদের নিজস্ব ব্যাংক তথ্য, পাসওয়ার্ড বা গোপনীয় আর্থিক তথ্য চ্যাটে শেয়ার না করার জন্য অনুরোধ করা হচ্ছে। সাইটে প্রদর্শিত কোনো বিজ্ঞাপন বা বহিরাগত লিংকের বিষয়বস্তু এবং সেবার দায় সংশ্লিষ্ট তৃতীয় পক্ষের।'
                    : 'User-der nijer bank info, password ba personal financial tothyo chat-e share na korar onurodh kora hochhe. Site-er third-party ads ba external link-er dayitto songslishto third-party-r.'}
                </p>
              </div>
            </>
          )}
        </article>
      </main>

      {/* Footer */}
      <footer
        className={`border-t bg-white ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        <div
          className={`max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs ${
            romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-2">
            {PAGE_LINKS.map((item) => (
              <a
                key={item.slug}
                href={item.href}
                onClick={(e) => handleNavClick(e, item.slug)}
                className={`hover:underline underline-offset-4 ${
                  page === item.slug ? 'font-bold text-[#BE123C]' : ''
                }`}
              >
                {lang === 'bn' ? item.titleBn : item.titleBanglish}
              </a>
            ))}
          </div>
          <div className="flex items-center gap-4">
            <a
              href="/"
              onClick={(e) => handleNavClick(e, 'home')}
              className="hover:underline underline-offset-4"
            >
              {lang === 'bn' ? 'হোম' : 'Home'}
            </a>
            {onOpenAdminLogin && (
              <button
                type="button"
                onClick={onOpenAdminLogin}
                className="text-[#8A8D91] hover:text-[#050505] hover:underline underline-offset-4 cursor-pointer"
              >
                {lang === 'bn' ? 'অ্যাডমিন প্যানেল' : 'Admin Login'}
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};
