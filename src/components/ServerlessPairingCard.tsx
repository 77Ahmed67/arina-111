import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Bluetooth, Check, Copy, Info, QrCode, ScanLine, UserPlus } from 'lucide-react';
import type { CameraState } from '../hooks/useCamera';
import { QrScannerModal } from './QrScannerModal';

interface ServerlessPairingCardProps {
  camera: CameraState;
  isHost: boolean;
  connectedPeers: number;
  pendingOfferCode: string | null;
  pendingAnswerCode: string | null;
  pairingBusy: boolean;
  onGenerateOffer: () => Promise<string | null>;
  onAcceptAnswer: (code: string) => Promise<boolean>;
  onClearCodes: () => void;
}

interface BluetoothDeviceLike {
  name?: string;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: { acceptAllDevices?: boolean }) => Promise<BluetoothDeviceLike>;
  };
}

export function ServerlessPairingCard({
  camera,
  isHost,
  connectedPeers,
  pendingOfferCode,
  pairingBusy,
  onGenerateOffer,
  onAcceptAnswer,
  onClearCodes,
}: ServerlessPairingCardProps) {
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [answerInput, setAnswerInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [btMsg, setBtMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingOfferCode || !qrCanvasRef.current) return;
    if (pendingOfferCode.length <= 2900) {
      void QRCode.toCanvas(qrCanvasRef.current, pendingOfferCode, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'L',
        color: { dark: '#0c1015', light: '#f8fafc' },
      });
    }
  }, [pendingOfferCode]);

  const handleCopy = async () => {
    if (!pendingOfferCode) return;
    try {
      await navigator.clipboard.writeText(pendingOfferCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handlePasteAndConnect = async (raw?: string) => {
    const val = (raw ?? answerInput).trim();
    if (!val) return;
    const ok = await onAcceptAnswer(val);
    if (ok) {
      setAnswerInput('');
      setShowScanner(false);
    }
  };

  const handleBtCheck = async () => {
    const nav = navigator as NavigatorWithBluetooth;
    if (!nav.bluetooth?.requestDevice) {
      setBtMsg('متصفحك لا يدعم Web Bluetooth. استخدم ربط البلوتوث بالإنترنت (Bluetooth Tethering) أو هوت سبوت ثم اقترن بالـ QR.');
      return;
    }
    try {
      const dev = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
      setBtMsg(`تم العثور على "${dev.name || 'جهاز قريب'}" — للعب بدون سيرفر فعّل الهوت سبوت أو ربط البلوتوث ثم امسح كود QR.`);
    } catch {
      setBtMsg('تم إلغاء البحث. يمكنك الاقتران فوراً بكود QR أو النسخ بدون سيرفر.');
    }
  };

  if (!isHost) {
    return (
      <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/25 p-4 text-sm text-emerald-100">
        <p className="font-bold">متصل مباشرة بهاتف المضيف بدون سيرفر ✓</p>
        <p className="mt-1 text-xs text-emerald-200/80">
          الطلقات والدم (100) تتبادل فوراً بين التليفونات عبر اتصال مباشر.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-[#121820]/88 p-5 space-y-4 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-amber-400" />
            <span>إضافة أصحابك بدون سيرفر (مباشر بين الهواتف)</span>
          </h3>
          <p className="text-xs text-slate-400">
            متصلين الآن: <strong className="font-mono-num text-amber-300">{connectedPeers}</strong> · يشتغل على هوت سبوت أو ربط البلوتوث أو نفس الواي فاي
          </p>
        </div>

        <button
          onClick={() => void handleBtCheck()}
          className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
        >
          <Bluetooth className="h-4 w-4" />
          <span>بحث بلوتوث</span>
        </button>
      </div>

      {btMsg && (
        <p className="rounded-lg border border-sky-400/25 bg-sky-950/40 px-3 py-2 text-xs text-sky-100">
          {btMsg}
        </p>
      )}

      {!pendingOfferCode ? (
        <button
          disabled={pairingBusy}
          onClick={() => void onGenerateOffer()}
          className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
        >
          <QrCode className="h-5 w-5" />
          <span>{pairingBusy ? 'جاري تجهيز كود الدعوة...' : 'إنشاء كود دعوة لصاحبك (خطوتين فقط)'}</span>
        </button>
      ) : (
        <div className="space-y-4 rounded-xl border border-amber-400/30 bg-black/35 p-4">
          <div className="flex flex-col sm:flex-row items-center gap-4">
            {pendingOfferCode.length <= 2900 && (
              <div className="shrink-0 rounded-xl bg-[#f8fafc] p-2 shadow-lg">
                <canvas ref={qrCanvasRef} className="block h-[200px] w-[200px]" />
              </div>
            )}
            <div className="flex-1 space-y-2 text-xs text-slate-200 w-full">
              <p className="font-bold text-amber-300">خطوة 1: خلّي صاحبك يمسح كود QR أو ينسخ هذا الكود</p>
              <input
                type="text"
                readOnly
                dir="ltr"
                value={pendingOfferCode}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full min-h-[38px] rounded-lg border border-white/15 bg-black/50 px-2.5 text-[11px] font-mono-num text-slate-300 focus:border-amber-400 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => void handleCopy()}
                  className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/10 px-3 font-bold text-white hover:bg-white/20"
                >
                  {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  <span>{copied ? 'تم نسخ كود الدعوة' : 'نسخ كود الدعوة'}</span>
                </button>
                <button
                  onClick={onClearCodes}
                  className="min-h-[40px] rounded-lg border border-white/15 px-3 text-slate-300 hover:bg-white/10"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>

          <div className="border-t border-white/10 pt-3 space-y-2">
            <p className="text-xs font-bold text-emerald-300">خطوة 2: امسح أو الصق كود الرد من تليفون صاحبك</p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                dir="ltr"
                value={answerInput}
                onChange={(e) => setAnswerInput(e.target.value)}
                placeholder="الصق كود الرد هنا..."
                className="flex-1 min-w-[180px] min-h-[44px] rounded-xl border border-white/15 bg-black/50 px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
              />
              <button
                onClick={() => setShowScanner(true)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20"
              >
                <ScanLine className="h-4 w-4 text-amber-400" />
                <span>مسح QR</span>
              </button>
              <button
                disabled={pairingBusy || !answerInput.trim()}
                onClick={() => void handlePasteAndConnect()}
                className="min-h-[44px] rounded-xl bg-emerald-500 px-4 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                ربط
              </button>
            </div>
          </div>
        </div>
      )}

      <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-400">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>
          المتصفحات تمنع الاتصال المباشر بالبلوتوث وحده بين هاتفين؛ هذا الاتصال المباشر يعمل بدون أي سيرفر على نفس الهوت سبوت أو مشاركة الإنترنت بالبلوتوث أو الواي فاي.
        </span>
      </p>

      {showScanner && (
        <QrScannerModal
          title="امسح كود الرد من صاحبك"
          camera={camera}
          onScan={(code) => void handlePasteAndConnect(code)}
          onClose={() => setShowScanner(false)}
        />
      )}
    </div>
  );
}
