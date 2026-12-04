import React, { useState } from 'react';
import { ArrowLeft, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Language } from '../types';

interface AdminLoginViewProps {
  lang: Language;
  isSigningIn: boolean;
  authError: string | null;
  signedInEmail: string | null;
  isNonAdminSignedIn: boolean;
  onGoogleAdminSignIn: () => void;
  onSignOut: () => void;
  onBackToSite: () => void;
  onToggleLang: () => void;
}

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

export const AdminLoginView: React.FC<AdminLoginViewProps> = ({
  lang,
  isSigningIn,
  authError,
  signedInEmail,
  isNonAdminSignedIn,
  onGoogleAdminSignIn,
  onSignOut,
  onBackToSite,
  onToggleLang,
}) => {
  const [acknowledgedTip, setAcknowledgedTip] = useState(false);

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-md w-full mx-auto flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={onBackToSite}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{lang === 'bn' ? 'সাইটে ফিরে যান' : 'Site-e Fire Jan'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleLang}
          className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 border border-slate-700 rounded-lg transition-colors cursor-pointer"
        >
          {lang === 'bn' ? 'Banglish' : 'বাংলা'}
        </button>
      </div>

      <main className="max-w-md w-full mx-auto my-auto py-8">
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
                BartaConnect Control Plane
              </p>
              <h1 className="mt-1 text-xl sm:text-2xl font-bold text-white tracking-tight">
                {lang === 'bn' ? 'অ্যাডমিন ড্যাশবোর্ড লগইন' : 'Admin Dashboard Login'}
              </h1>
              <p className="mt-2 text-xs sm:text-sm text-slate-400 leading-relaxed">
                {lang === 'bn'
                  ? 'শুধুমাত্র অনুমোদিত অ্যাডমিন Google অ্যাকাউন্ট দিয়ে ড্যাশবোর্ডে প্রবেশ করা যাবে।'
                  : 'Shudhumatro onumodito Admin Google account diye dashboard-e probesh kora jabe.'}
              </p>
            </div>
          </div>

          {isNonAdminSignedIn && (
            <div className="bg-amber-500/10 border border-amber-400/30 rounded-2xl p-4 space-y-3 text-xs text-amber-200">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-100">
                    {lang === 'bn'
                      ? 'এই অ্যাকাউন্টে অ্যাডমিন অনুমতি নেই'
                      : 'Ei account-e Admin onumoti nei'}
                  </p>
                  <p className="leading-relaxed">
                    {lang === 'bn'
                      ? `বর্তমান সাইন ইন (${signedInEmail || 'Client'}) সাধারণ ইউজার অ্যাকাউন্ট। অ্যাডমিন ইমেইল দিয়ে লগইন করতে নিচে সাইন আউট করুন।`
                      : `Bortomane (${signedInEmail || 'Client'}) sadharon user account diye sign in ache. Admin email diye login korte niche sign out korun.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="w-full py-2 text-xs font-semibold text-slate-950 bg-amber-300 hover:bg-amber-200 rounded-xl transition-colors cursor-pointer"
              >
                {lang === 'bn' ? 'সাইন আউট করে অ্যাডমিন অ্যাকাউন্ট দিন' : 'Sign Out kore Admin Account din'}
              </button>
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="text-xs text-red-200 bg-red-500/15 border border-red-500/30 rounded-xl px-3.5 py-2.5 leading-relaxed text-center"
            >
              {authError}
            </div>
          )}

          {!isNonAdminSignedIn && (
            <button
              type="button"
              onClick={onGoogleAdminSignIn}
              disabled={isSigningIn}
              className="w-full min-h-[48px] flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-slate-900 bg-white hover:bg-slate-100 disabled:opacity-60 rounded-2xl shadow-md transition-all cursor-pointer"
            >
              <GoogleMarkIcon />
              <span>
                {isSigningIn
                  ? lang === 'bn'
                    ? 'যাচাই হচ্ছে...'
                    : 'Jachai hocche...'
                  : lang === 'bn'
                    ? 'অ্যাডমিন Google সাইন ইন'
                    : 'Admin Google Sign In'}
              </span>
            </button>
          )}

          <div className="pt-2 border-t border-slate-800 text-center">
            <button
              type="button"
              onClick={() => setAcknowledgedTip((p) => !p)}
              className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
            >
              {lang === 'bn'
                ? 'সুরক্ষিত অ্যাডমিন পোর্টাল (?admin=1)'
                : 'Surokkhito Admin Portal (?admin=1)'}
            </button>
            {acknowledgedTip && (
              <p className="mt-2 text-[11px] text-slate-400">
                {lang === 'bn'
                  ? 'ক্লায়েন্টদের জন্য লগইন লিংক আলাদা রাখা হয়েছে।'
                  : 'Client-der jonno login link alada rakha hoyeche.'}
              </p>
            )}
          </div>
        </div>
      </main>

      <footer className="text-center text-[11px] text-slate-500 pb-2">
        BartaConnect Admin Plane
      </footer>
    </div>
  );
};
