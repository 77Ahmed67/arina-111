import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, X } from 'lucide-react';
import type { CameraState } from '../hooks/useCamera';

interface QrScannerModalProps {
  title: string;
  camera: CameraState;
  onScan: (data: string) => void;
  onClose: () => void;
}

export function QrScannerModal({ title, camera, onScan, onClose }: QrScannerModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const doneRef = useRef(false);
  const [hint, setHint] = useState('وجّه الكاميرا على كود QR في تليفون صاحبك');

  useEffect(() => {
    doneRef.current = false;
    if (!camera.streamActive) {
      void camera.setCameraMode('environment');
    }
  }, []);

  useEffect(() => {
    if (!camera.streamActive) return;
    const id = window.setInterval(() => {
      if (doneRef.current) return;
      const video = camera.videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

      const w = Math.min(720, video.videoWidth);
      const h = Math.round((video.videoHeight / video.videoWidth) * w);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const code = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
      if (code?.data) {
        doneRef.current = true;
        setHint('تم المسح بنجاح!');
        onScan(code.data);
      }
    }, 160);
    return () => window.clearInterval(id);
  }, [camera.streamActive, camera.videoRef, onScan]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0c1015]">
      <video
        ref={camera.videoRef}
        playsInline
        muted
        autoPlay
        className="h-full w-full object-cover"
      />
      <canvas ref={canvasRef} className="hidden" />

      <div className="fixed inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/85 to-transparent p-4 pt-safe">
        <div>
          <h2 className="font-display text-lg font-bold text-white">{title}</h2>
          <p className="text-xs text-slate-300">{hint}</p>
        </div>
        <button
          onClick={onClose}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white"
          aria-label="إغلاق"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="pointer-events-none fixed left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2">
        <div className="h-60 w-60 rounded-3xl border-4 border-amber-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]" />
      </div>

      {!camera.streamActive && (
        <div className="fixed inset-0 z-10 flex flex-col items-center justify-center bg-[#0c1015]/95 p-6 text-center">
          <Camera className="h-12 w-12 text-amber-400 mb-3" />
          <p className="text-sm font-bold text-white">افتح الكاميرا لمسح الكود</p>
          <button
            onClick={() => void camera.setCameraMode('environment')}
            className="mt-4 min-h-[46px] rounded-xl bg-amber-500 px-6 text-sm font-extrabold text-slate-950"
          >
            فتح الكاميرا
          </button>
        </div>
      )}
    </div>
  );
}
