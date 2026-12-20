import { useEffect, useState } from 'react';
import { Camera, Check, RefreshCw, X } from 'lucide-react';
import type { CameraState } from '../hooks/useCamera';
import { sampleCenterColor } from '../lib/colorDetect';
import type { HsvColor } from '../shared/types';

interface ColorCalibratorModalProps {
  camera: CameraState;
  currentColor: HsvColor | null;
  onSave: (color: HsvColor) => void;
  onClose: () => void;
}

export function ColorCalibratorModal({ camera, currentColor, onSave, onClose }: ColorCalibratorModalProps) {
  const [livePreview, setLivePreview] = useState<HsvColor | null>(currentColor);

  useEffect(() => {
    if (!camera.streamActive) {
      void camera.setCameraMode('environment');
    }
  }, []);

  useEffect(() => {
    if (!camera.streamActive) return;
    const id = window.setInterval(() => {
      if (camera.videoRef.current) {
        const sampled = sampleCenterColor(camera.videoRef.current);
        if (sampled) setLivePreview(sampled);
      }
    }, 180);
    return () => window.clearInterval(id);
  }, [camera.streamActive, camera.videoRef]);

  const handleCapture = () => {
    if (camera.videoRef.current) {
      const sampled = sampleCenterColor(camera.videoRef.current);
      if (sampled) {
        onSave(sampled);
        onClose();
        return;
      }
    }
    if (livePreview) {
      onSave(livePreview);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0c1015]">
      <video
        ref={camera.videoRef}
        playsInline
        muted
        autoPlay
        className={`h-full w-full object-cover ${camera.mode === 'user' ? '-scale-x-100' : ''}`}
      />

      {/* Top instruction bar */}
      <div className="fixed inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/85 to-transparent p-4 pt-safe">
        <div>
          <h2 className="font-display text-lg font-bold text-white">التقط لون لبسك</h2>
          <p className="text-xs text-slate-300">وجّه المربع على تيشيرت أو جاكيت اللاعب عشان أصحابك يصوبوا عليه</p>
        </div>
        <button
          onClick={onClose}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white border border-white/20"
          aria-label="إغلاق"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Center sampling square */}
      <div className="pointer-events-none fixed left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-3">
        <div
          className="h-32 w-32 rounded-2xl border-4 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
          style={{ borderColor: livePreview?.hex || '#f59e0b' }}
        />
        <div className="flex items-center gap-2 rounded-full bg-black/75 px-3.5 py-1.5 text-xs font-bold text-white backdrop-blur-md">
          <span
            className="h-4 w-4 rounded-full border border-white/60"
            style={{ backgroundColor: livePreview?.hex || '#f59e0b' }}
          />
          <span className="font-mono-num">{livePreview ? livePreview.hex.toUpperCase() : 'جاري القراءة...'}</span>
        </div>
      </div>

      {/* Bottom controls */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-center gap-3 bg-gradient-to-t from-black/90 to-transparent p-5 pb-safe">
        <button
          onClick={() => void camera.setCameraMode(camera.mode === 'environment' ? 'user' : 'environment')}
          className="flex min-h-[52px] items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-bold text-white backdrop-blur-md"
        >
          <RefreshCw className="h-4 w-4" />
          <span>قلب الكاميرا</span>
        </button>
        <button
          disabled={!livePreview}
          onClick={handleCapture}
          className="flex flex-1 max-w-xs min-h-[52px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 text-sm font-extrabold text-slate-950 shadow-lg disabled:opacity-50"
        >
          <Check className="h-5 w-5" />
          <span>حفظ هذا اللون</span>
        </button>
      </div>

      {!camera.streamActive && (
        <div className="fixed inset-0 z-10 flex flex-col items-center justify-center bg-[#0c1015]/95 p-6 text-center">
          <Camera className="h-12 w-12 text-amber-400 mb-3" />
          <p className="text-base font-bold text-white">افتح الكاميرا لالتقاط لون اللبس</p>
          <p className="mt-1 text-xs text-slate-400">{camera.error || 'اسمح بصلاحية الكاميرا عند ظهور الطلب'}</p>
          <button
            onClick={() => void camera.setCameraMode('environment')}
            className="mt-5 min-h-[46px] rounded-xl bg-amber-500 px-6 text-sm font-extrabold text-slate-950"
          >
            فتح الكاميرا
          </button>
        </div>
      )}
    </div>
  );
}
