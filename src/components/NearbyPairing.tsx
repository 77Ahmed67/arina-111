import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Bluetooth, Check, Info, QrCode, Smartphone } from 'lucide-react';

interface NearbyPairingProps {
  roomId: string;
}

interface BluetoothDeviceLike {
  name?: string;
  id?: string;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: { acceptAllDevices?: boolean }) => Promise<BluetoothDeviceLike>;
  };
}

export function NearbyPairing({ roomId }: NearbyPairingProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showQr, setShowQr] = useState(true);
  const [btStatus, setBtStatus] = useState<'idle' | 'scanning' | 'found' | 'unsupported' | 'cancelled'>('idle');
  const [btDeviceName, setBtDeviceName] = useState<string>('');

  const inviteUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?room=${roomId}` : `/?room=${roomId}`;

  useEffect(() => {
    if (!showQr || !canvasRef.current) return;
    void QRCode.toCanvas(canvasRef.current, inviteUrl, {
      width: 148,
      margin: 1,
      color: {
        dark: '#0c1015',
        light: '#f8fafc',
      },
    });
  }, [inviteUrl, showQr]);

  const handleBluetoothScan = async () => {
    const nav = navigator as NavigatorWithBluetooth;
    if (!nav.bluetooth || typeof nav.bluetooth.requestDevice !== 'function') {
      setBtStatus('unsupported');
      return;
    }
    setBtStatus('scanning');
    try {
      const device = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
      setBtDeviceName(device.name || 'جهاز بلوتوث قريب');
      setBtStatus('found');
    } catch {
      setBtStatus('cancelled');
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-black/30 p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Bluetooth className="h-4 w-4 text-sky-400" />
          <span>الاقتران مع أصحابك القريبين</span>
        </div>
        <button
          onClick={() => setShowQr((v) => !v)}
          className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
        >
          <QrCode className="h-3.5 w-3.5 text-amber-400" />
          <span>{showQr ? 'إخفاء QR' : 'إظهار QR'}</span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-4">
        {showQr && (
          <div className="shrink-0 rounded-xl bg-[#f8fafc] p-2 shadow-md">
            <canvas ref={canvasRef} className="block h-[132px] w-[132px]" />
          </div>
        )}

        <div className="flex-1 space-y-2.5 text-xs leading-relaxed text-slate-300">
          <p className="flex items-start gap-2">
            <Smartphone className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <span>
              خلّي أصحابك يمسحوا الكود بكاميرا الجوال للدخول مباشرة إلى فريقك.
            </span>
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void handleBluetoothScan()}
              disabled={btStatus === 'scanning'}
              className="flex min-h-[40px] items-center gap-2 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3.5 text-xs font-bold text-sky-200 transition-colors hover:bg-sky-500/25 disabled:opacity-60"
            >
              <Bluetooth className="h-4 w-4" />
              <span>{btStatus === 'scanning' ? 'جاري البحث...' : 'بحث بلوتوث عن الأجهزة القريبة'}</span>
            </button>

            {btStatus === 'found' && (
              <span className="flex items-center gap-1 text-emerald-300 font-semibold">
                <Check className="h-3.5 w-3.5" />
                <span>تم العثور: {btDeviceName}</span>
              </span>
            )}
          </div>

          <p className="flex items-start gap-1.5 text-[11px] text-slate-400">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
            <span>
              {btStatus === 'unsupported'
                ? 'متصفحك لا يدعم Web Bluetooth حالياً (غير مدعوم على iOS Safari). اللعب الجماعي يعمل فوراً عبر الغرفة (واي فاي / هوت سبوت / إنترنت).'
                : 'ملاحظة تقنية: متصفحات الويب لا تسمح بنقل بيانات اللعب مباشرة من هاتف لهاتف عبر البلوتوث فقط، لذلك تُزامن المعركة لحظياً عبر نفس الغرفة باستخدام Wi-Fi أو الهوت سبوت أو بيانات الهاتف.'}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
