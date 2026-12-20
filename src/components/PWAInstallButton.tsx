import { useState } from 'react';
import { Check, Copy, Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors inside restricted frames
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="flex min-h-[42px] items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 active:scale-95 whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" />
        <span>تثبيت التطبيق</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#121821] p-5 text-right text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-white">تثبيت ساحة AR</h3>
                  <p className="text-[11px] text-slate-400">على الشاشة الرئيسية بوضع كامل الشاشة</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-sm text-slate-200">
                <li className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xs font-extrabold text-slate-950">
                    1
                  </span>
                  <span>
                    افتح الرابط في متصفح <strong className="text-white">Safari</strong> واضغط على زر{' '}
                    <strong className="inline-flex items-center gap-1 text-amber-300">
                      مشاركة <Share className="inline h-3.5 w-3.5" />
                    </strong>{' '}
                    في الأسفل.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xs font-extrabold text-slate-950">
                    2
                  </span>
                  <span>
                    انزل للأسفل واختر <strong className="text-white">إضافة إلى الشاشة الرئيسية</strong>{' '}
                    (Add to Home Screen).
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xs font-extrabold text-slate-950">
                    3
                  </span>
                  <span>
                    اضغط <strong className="text-white">إضافة</strong>، وسيظهر التطبيق بأيقونته على موبايلك.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm text-slate-200">
                <li className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xs font-extrabold text-slate-950">
                    1
                  </span>
                  <span>
                    افتح الرابط في متصفح <strong className="text-white">Chrome</strong> واضغط على قائمة{' '}
                    <strong className="inline-flex items-center gap-0.5 text-amber-300">
                      الثلاث نقاط <MoreVertical className="inline h-3.5 w-3.5" />
                    </strong>{' '}
                    أعلى الشاشة.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xs font-extrabold text-slate-950">
                    2
                  </span>
                  <span>
                    اختر <strong className="text-white">تثبيت التطبيق</strong> أو{' '}
                    <strong className="text-white">إضافة إلى الشاشة الرئيسية</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xs font-extrabold text-slate-950">
                    3
                  </span>
                  <span>
                    سيُثبّت التطبيق مباشرة على موبايلك ويفتح بدون شريط المتصفح.
                  </span>
                </li>
              </ol>
            )}

            <p className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-200">
              ملحوظة: ده تطبيق ويب مُثبّت (PWA) مش ملف APK، وبيشتغل مع أصحابك بالإنترنت أو الهوتسبوت (بدون بلوتوث).
            </p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={handleCopyUrl}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 py-2.5 text-xs font-bold text-white hover:bg-white/15"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? 'تم النسخ' : 'نسخ رابط التطبيق'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex-1 rounded-xl bg-amber-500 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
              >
                فهمت
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
