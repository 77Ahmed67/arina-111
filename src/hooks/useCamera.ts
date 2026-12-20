import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraMode = 'environment' | 'user' | 'backdrop';

export interface CameraState {
  mode: CameraMode;
  streamActive: boolean;
  error: string | null;
  requesting: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  setCameraMode: (mode: CameraMode) => Promise<void>;
  stopCamera: () => void;
}

export function useCamera(initialMode: CameraMode = 'backdrop'): CameraState {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [mode, setMode] = useState<CameraMode>(initialMode);
  const [streamActive, setStreamActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamActive(false);
  }, []);

  const attachStream = useCallback(async (stream: MediaStream) => {
    streamRef.current = stream;
    const video = videoRef.current;
    if (video) {
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Ignore autoplay interruption until user interaction
      }
    }
    setStreamActive(true);
  }, []);

  const setCameraMode = useCallback(
    async (targetMode: CameraMode) => {
      setError(null);
      if (targetMode === 'backdrop') {
        stopCamera();
        setMode('backdrop');
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('الكاميرا غير مدعومة في هذا المتصفح — تم تفعيل الخلفية التكتيكية');
        setMode('backdrop');
        return;
      }

      setRequesting(true);
      stopCamera();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        setMode(targetMode);
        await attachStream(stream);
      } catch {
        // Try fallback without facingMode constraint (desktop webcams)
        try {
          const fallback = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          setMode('user');
          await attachStream(fallback);
        } catch {
          setError('تعذر فتح الكاميرا — تأكد من السماح بصلاحية الكاميرا أو العب بالخلفية التكتيكية');
          setMode('backdrop');
        }
      } finally {
        setRequesting(false);
      }
    },
    [attachStream, stopCamera],
  );

  // Re-bind stream if <video> mounts after stream opened
  useEffect(() => {
    if (streamRef.current && videoRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  });

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  return {
    mode,
    streamActive,
    error,
    requesting,
    videoRef,
    setCameraMode,
    stopCamera,
  };
}
