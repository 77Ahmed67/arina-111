import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Info, QrCode, Share2, Smartphone, Wifi } from 'lucide-react';

interface NearbyPairingProps {
  roomId: string;
}

export function NearbyPairing({ roomId }: NearbyPairingProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showQr, setShowQr] = useState(true);
  const [copied, setCopied] = useState(false);

  const inviteUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?room=${roomId}` : `/?room=${roomId}`;

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    `ادخل معايا لعبة ساحة AR! رمز الغرفة: ${roomId}\n${inviteUrl}`,
  )}`;

  useEffect(() => {
    if (!showQr || !canvasRef.current) return;
    void QRCode.toCanvas(canvasRef.current, inviteUrl, {
      width: 176,
      margin: 2,
      color: {
        dark: '#0c1015',
        light: '#f8fafc',
      },
    });
  }, [inviteUrl, showQr]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-[#121820]/88 p-5 space-y-4 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-base font-bold text-white">
          <QrCode className="h-5 w-5 text-amber-400" />
          <span>دخل أصحابك معاك في ثانية</span>
        </div>
        <button
          onClick={() => setShowQr((v) => !v)}
          className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
        >
          <span>{showQr ? 'إخفاء QR' : 'إظهار QR'}</span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-4">
        {showQr && (
          <div className="shrink-0 rounded-xl bg-[#f8fafc] p-2.5 shadow-lg">
            <canvas ref={canvasRef} className="block h-[160px] w-[160px]" />
          </div>
        )}

        <div className="flex-1 space-y-3 text-xs leading-relaxed text-slate-300 w-full">
          <p className="flex items-start gap-2">
            <Smartphone className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <span>
              أول ما صاحبك يمسح كود <strong className="text-white">QR</strong> بكاميرا موبايله هيدخل معاك الغرفة <strong className="text-emerald-300">تلقائياً فوراً</strong> من غير ما يكتب الكود.
            </span>
          </p>

          <div className="flex flex-wrap gap-2">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
            >
              <Share2 className="h-4 w-4" />
              <span>إرسال على واتساب</span>
            </a>
            <button
              onClick={() => void handleCopy()}
              className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-bold text-white hover:bg-white/20"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              <span>{copied ? 'تم النسخ' : 'نسخ رابط الغرفة'}</span>
            </button>
          </div>

          <p className="flex items-start gap-2 rounded-xl border border-white/10 bg-black/30 p-3 text-[11px] text-slate-300">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-sky-400" />
            <span>
              <strong className="text-white">بخصوص البلوتوث:</strong> أي موقع ويب (على أندرويد أو آيفون) ممنوع من الاتصال المباشر بالبلوتوث بين هاتفين — ده قيد من المتصفح نفسه. البديل اللي شغال فوراً: <strong className="text-amber-300">هوت سبوت / مشاركة نت بالبلوتوث / واي فاي</strong> مع مسح كود QR.
            </span>
          </p>

          <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Wifi className="h-3.5 w-3.5 text-emerald-400" />
            <span>كل لاعب على موبايله يفتح الكاميرا ويصوّب على صاحبه في الأوضة.</span>
          </p>
        </div>
      </div>
    </div>
  );
}
