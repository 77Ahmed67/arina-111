import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bluetooth,
  Camera,
  Check,
  Copy,
  Crown,
  LogOut,
  Palette,
  Play,
  ScanLine,
  Share2,
  Users,
  VideoOff,
  Volume2,
  WifiOff,
} from 'lucide-react';
import {
  MAX_TEAM_SIZE,
  TEAMS,
  WEAPON_ORDER,
  WEAPONS,
  type DetectionMode,
  type GameMode,
  type HsvColor,
  type RoomSnapshot,
  type TeamId,
} from '../shared/types';
import type { CameraState } from '../hooks/useCamera';
import type { P2PRoomState } from '../hooks/useP2PRoom';
import type { TransportMode } from '../App';
import { ASSETS } from '../lib/assets';
import { soundEngine } from '../lib/audio';
import { ColorCalibratorModal } from './ColorCalibratorModal';
import { PWAInstallButton } from './PWAInstallButton';
import { NearbyPairing } from './NearbyPairing';
import { QrScannerModal } from './QrScannerModal';
import { ServerlessPairingCard } from './ServerlessPairingCard';

interface LobbyScreenProps {
  transport: TransportMode;
  onChangeTransport: (t: TransportMode) => void;
  serverConnected: boolean;
  autoJoining?: boolean;
  p2p: P2PRoomState;
  snapshot: RoomSnapshot | null;
  myPlayerId: string | null;
  error: string | null;
  camera: CameraState;
  initialRoomCode: string;
  onClearError: () => void;
  onCreateOnlineRoom: (name: string, mode: GameMode, detectionMode: DetectionMode, team?: TeamId) => void;
  onJoinOnlineRoom: (roomId: string, name: string, team?: TeamId) => void;
  onLeaveRoom: () => void;
  onToggleReady: (ready: boolean) => void;
  onSwitchTeam: (team: TeamId) => void;
  onSetShirtColor: (color: HsvColor | null) => void;
  onUpdateSettings: (settings: { mode?: GameMode; detectionMode?: DetectionMode }) => void;
  onStartMatch: () => void;
}

const MODE_LABELS: Record<GameMode, { title: string; desc: string }> = {
  elimination: { title: 'جولة إقصاء', desc: 'دم كل واحد 100 · اللي يموت يطلع لحد ما فريق يكسب' },
  respawn: { title: 'قتال سريع', desc: 'دم كل واحد 100 · اللي يموت يرجع بعد 5 ثواني' },
};

const DETECT_LABELS: Record<DetectionMode, { title: string; desc: string }> = {
  color: { title: 'قفل على لون اللبس', desc: 'الكاميرا تقفل فقط على لون تيشيرت أو فريق الخصم' },
  free: { title: 'تصويب حر', desc: 'تضرب بأي لبس وتبعت صورة إثبات للخصم لحظة الإصابة' },
};

export function LobbyScreen({
  transport,
  onChangeTransport,
  serverConnected,
  autoJoining = false,
  p2p,
  snapshot,
  myPlayerId,
  error,
  camera,
  initialRoomCode,
  onClearError,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onLeaveRoom,
  onToggleReady,
  onSwitchTeam,
  onSetShirtColor,
  onUpdateSettings,
  onStartMatch,
}: LobbyScreenProps) {
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem('ar_arena_player_name') || '';
    } catch {
      return '';
    }
  });
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [offerInput, setOfferInput] = useState('');
  const [mode, setMode] = useState<GameMode>('elimination');
  const [detectionMode, setDetectionMode] = useState<DetectionMode>('color');
  const [preferredTeam, setPreferredTeam] = useState<TeamId>('alpha');
  const [copied, setCopied] = useState(false);
  const [answerCopied, setAnswerCopied] = useState(false);
  const [showCalibrator, setShowCalibrator] = useState(false);
  const [showOfferScanner, setShowOfferScanner] = useState(false);
  const [showRoomScanner, setShowRoomScanner] = useState(false);
  const answerCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(initialRoomCode);
      onChangeTransport('online');
    }
  }, [initialRoomCode, onChangeTransport]);

  useEffect(() => {
    if (!p2p.pendingAnswerCode || !answerCanvasRef.current) return;
    if (p2p.pendingAnswerCode.length <= 2900) {
      void QRCode.toCanvas(answerCanvasRef.current, p2p.pendingAnswerCode, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'L',
        color: { dark: '#0c1015', light: '#f8fafc' },
      });
    }
  }, [p2p.pendingAnswerCode]);

  const persistName = (val: string) => {
    setName(val);
    try {
      localStorage.setItem('ar_arena_player_name', val);
    } catch {
      // Ignore
    }
  };

  const activeName = name.trim() || 'مقاتل';
  const me = snapshot?.players.find((p) => p.id === myPlayerId);
  const isHost = Boolean(me && snapshot && snapshot.hostId === me.id);
  const alphaPlayers = snapshot ? snapshot.players.filter((p) => p.team === 'alpha') : [];
  const bravoPlayers = snapshot ? snapshot.players.filter((p) => p.team === 'bravo') : [];

  const isDevPreview =
    typeof window !== 'undefined' && window.location.hostname.includes('ais-dev-');

  const sharedAppUrl =
    typeof window !== 'undefined'
      ? window.location.origin.replace('://ais-dev-', '://ais-pre-')
      : '';

  // IMPORTANT: Always invite to the exact same origin where the room actually exists!
  // Rewriting ais-dev -> ais-pre breaks the room code because they are two separate servers.
  const getInviteUrl = (roomId: string) => {
    if (typeof window === 'undefined') return `/?room=${roomId}`;
    return `${window.location.origin}/?room=${roomId}`;
  };

  const getWhatsappHref = (roomId: string) => {
    const inviteUrl = getInviteUrl(roomId);
    const text = `ادخل معايا لعبة ساحة AR! رمز الغرفة: ${roomId}\n${inviteUrl}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  const extractRoomCode = (raw: string): string => {
    const urlMatch = raw.match(/[?&]room=([A-Za-z0-9]{4,5})/i);
    if (urlMatch) return urlMatch[1].toUpperCase();
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return cleaned.slice(0, 5);
  };

  const handleScanRoomQr = (raw: string) => {
    const code = extractRoomCode(raw);
    if (code.length >= 4) {
      setShowRoomScanner(false);
      setJoinCode(code);
      onJoinOnlineRoom(code, activeName, preferredTeam);
    }
  };

  const handleCopyInvite = async () => {
    if (!snapshot) return;
    const url = getInviteUrl(snapshot.id);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyAnswer = async () => {
    if (!p2p.pendingAnswerCode) return;
    try {
      await navigator.clipboard.writeText(p2p.pendingAnswerCode);
      setAnswerCopied(true);
      window.setTimeout(() => setAnswerCopied(false), 2000);
    } catch {
      setAnswerCopied(false);
    }
  };

  const handleJoinOffer = async (raw?: string) => {
    const code = (raw ?? offerInput).trim();
    if (!code) return;
    setShowOfferScanner(false);
    setOfferInput(code);
    await p2p.joinWithOfferCode(code, activeName, preferredTeam);
  };

  const togglePreviewCamera = () => {
    if (camera.streamActive) {
      void camera.setCameraMode('backdrop');
    } else {
      void camera.setCameraMode('environment');
    }
  };

  const handleStartWithCamera = () => {
    if (!camera.streamActive) {
      void camera.setCameraMode('environment');
    }
    onStartMatch();
  };

  const renderTeamColumn = (teamId: TeamId, teamPlayers: typeof alphaPlayers) => {
    const team = TEAMS[teamId];
    const isMyTeam = me?.team === teamId;
    const isFull = teamPlayers.length >= MAX_TEAM_SIZE;

    return (
      <div
        className={`rounded-2xl border p-4 transition-colors ${
          isMyTeam
            ? teamId === 'alpha'
              ? 'border-sky-400/55 bg-sky-950/35'
              : 'border-red-400/55 bg-red-950/35'
            : 'border-white/10 bg-black/25'
        }`}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full" style={{ backgroundColor: team.color }} />
            <h3 className="font-display text-lg font-bold text-white">{team.name}</h3>
          </div>
          <span className="font-mono-num text-xs font-bold text-slate-300">
            {teamPlayers.length} / {MAX_TEAM_SIZE}
          </span>
        </div>

        <div className="space-y-2 min-h-[164px]">
          {teamPlayers.map((player) => {
            const swatch = player.shirtColor?.hex ?? team.defaultHsv.hex;
            return (
              <div
                key={player.id}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0c1015]/65 px-3 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="h-9 w-9 rounded-full border-2 shrink-0 flex items-center justify-center text-[10px] font-bold text-white"
                    style={{ backgroundColor: swatch, borderColor: team.color }}
                  >
                    100
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-white">{player.name}</span>
                      {player.isHost && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {player.shirtColor ? 'تم حفظ لون اللبس' : `لون افتراضي (${team.shortName})`}
                    </span>
                  </div>
                </div>
                <span
                  className={`text-[11px] font-bold shrink-0 ${
                    player.ready || player.isHost ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {player.isHost ? 'مضيف' : player.ready ? 'جاهز' : 'ينتظر'}
                </span>
              </div>
            );
          })}

          {Array.from({ length: Math.max(0, MAX_TEAM_SIZE - teamPlayers.length) }).map((_, i) => (
            <div
              key={`empty-${teamId}-${i}`}
              className="flex items-center justify-center rounded-xl border border-dashed border-white/10 py-3 text-xs text-slate-500"
            >
              مكان متاح ({teamPlayers.length + i + 1})
            </div>
          ))}
        </div>

        <button
          disabled={isMyTeam || isFull}
          onClick={() => onSwitchTeam(teamId)}
          className={`mt-3 w-full min-h-[42px] rounded-xl text-xs font-bold transition-colors ${
            isMyTeam
              ? 'bg-white/10 text-slate-200 cursor-default'
              : isFull
              ? 'bg-white/5 text-slate-500 cursor-not-allowed'
              : teamId === 'alpha'
              ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
              : 'bg-red-500 text-white hover:bg-red-400'
          }`}
        >
          {isMyTeam ? 'أنت في هذا الفريق' : isFull ? 'الفريق مكتمل (4/4)' : `انضم إلى ${team.name}`}
        </button>
      </div>
    );
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0c1015] text-slate-100">
      {!showCalibrator && !showOfferScanner && (
        <video
          ref={camera.videoRef}
          playsInline
          muted
          autoPlay
          className={`fixed inset-0 h-full w-full object-cover ${
            camera.mode === 'user' ? '-scale-x-100' : ''
          } ${camera.streamActive ? 'opacity-65' : 'opacity-0 pointer-events-none'}`}
        />
      )}
      {!camera.streamActive && (
        <div className="fixed inset-0 bg-[#0c1015]">
          <img
            src={ASSETS.urbanArena}
            alt="ساحة معركة الواقع المعزز"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-45"
          />
        </div>
      )}
      <div className="fixed inset-0 bg-gradient-to-b from-[#0c1015]/80 via-[#0c1015]/60 to-[#0c1015]/95" />

      {/* Top Bar */}
      <header className="relative z-20 mx-auto flex max-w-6xl items-center justify-between gap-2.5 px-4 py-4 sm:gap-6 sm:px-8 sm:py-5">
        <span className="font-display text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 sm:text-2xl">
          ساحة AR
        </span>

        <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-slate-300">
          <a href="#play-panel" className="transition-colors hover:text-white whitespace-nowrap shrink-0">
            ابدأ اللعب
          </a>
          <a href="#how-it-works" className="transition-colors hover:text-white whitespace-nowrap shrink-0">
            طريقة الربط
          </a>
          <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
            {transport === 'p2p'
              ? 'بدون سيرفر (P2P)'
              : serverConnected
              ? 'غرفة سريعة · متصل'
              : 'غرفة سريعة · جاهز'}
          </span>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            onClick={togglePreviewCamera}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white backdrop-blur-md hover:bg-white/20 whitespace-nowrap shrink-0 sm:px-4"
          >
            {camera.streamActive ? (
              <>
                <VideoOff className="h-4 w-4 text-amber-300" />
                <span className="hidden sm:inline">إيقاف الكاميرا</span>
                <span className="sm:hidden">إيقاف</span>
              </>
            ) : (
              <>
                <Camera className="h-4 w-4 text-amber-400" />
                <span className="hidden sm:inline">تجربة الكاميرا</span>
                <span className="sm:hidden">الكاميرا</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-14 pt-4 sm:px-8 sm:pt-8">
        {autoJoining && !snapshot && (
          <div className="mb-5 flex items-center justify-center gap-3 rounded-xl border border-emerald-400/40 bg-emerald-950/75 px-4 py-3.5 text-sm font-bold text-emerald-100 backdrop-blur-md">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-ping" />
            <span>جاري الدخول الفوري لغرفة صاحبك ({initialRoomCode})...</span>
          </div>
        )}

        {(error || p2p.error) && (
          <div className="mb-5 flex items-center justify-between gap-4 rounded-xl border border-red-500/40 bg-red-950/70 px-4 py-3 text-sm text-red-100 backdrop-blur-md">
            <span>{error || p2p.error}</span>
            <button
              onClick={() => {
                onClearError();
                p2p.clearError();
              }}
              className="text-xs font-bold underline"
            >
              إغلاق
            </button>
          </div>
        )}

        {snapshot && snapshot.phase === 'lobby' ? (
          <div className="space-y-6">
            <div className="rounded-2xl border border-white/10 bg-[#121820]/88 p-5 sm:p-6 backdrop-blur-md">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                <div>
                  <p className="text-xs font-semibold text-slate-400">
                    {transport === 'p2p' ? 'غرفة مباشرة بدون سيرفر' : 'غرفة بكود سريع'} · دم كل واحد 100 · فريقين (1–4)
                  </p>
                  <div className="mt-1 flex items-center gap-3">
                    <span className="font-mono-num text-3xl sm:text-4xl font-bold tracking-[0.18em] text-amber-400">
                      {snapshot.id}
                    </span>
                    <span className="text-xs text-slate-400 flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      {snapshot.players.length}/8
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {transport === 'online' && (
                    <>
                      <a
                        href={getWhatsappHref(snapshot.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                      >
                        <Share2 className="h-4 w-4" />
                        <span>إرسال على واتساب</span>
                      </a>
                      <button
                        onClick={() => void handleCopyInvite()}
                        className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20"
                      >
                        {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                        <span>{copied ? 'تم النسخ' : 'نسخ الرابط'}</span>
                      </button>
                    </>
                  )}
                  <button
                    onClick={onLeaveRoom}
                    className="flex min-h-[44px] items-center justify-center rounded-xl border border-white/10 bg-white/5 px-3 text-red-300 hover:bg-red-500/20"
                    title="مغادرة الغرفة"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {transport === 'online' && isDevPreview && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-100">
                  <span>
                    أنت الآن على رابط التجربة الخاص، وأصحابك لن يروا هذه الغرفة على رابط المشاركة العام. افتحوا كلكم نفس رابط اللعب العام لتعمل الأكواد فوراً.
                  </span>
                  <a
                    href={sharedAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 font-extrabold text-slate-950 hover:bg-amber-300"
                  >
                    فتح رابط اللعب العام
                  </a>
                </div>
              )}

              {/* Calibrate Shirt Color */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-500/10 p-4">
                <div className="flex items-center gap-3">
                  <span
                    className="h-10 w-10 rounded-xl border-2 border-white/50 shrink-0"
                    style={{ backgroundColor: me?.shirtColor?.hex ?? (me ? TEAMS[me.team].defaultHsv.hex : '#38bdf8') }}
                  />
                  <div>
                    <p className="text-sm font-bold text-white">
                      {me?.shirtColor ? 'تم حفظ لون لبسك بنجاح!' : 'التقط لون لبسك عشان الكاميرا تقفل عليك صح'}
                    </p>
                    <p className="text-xs text-slate-300">
                      خلّي صاحبك يوجّه الكاميرا على تيشيرتك واضغط حفظ — أو البسوا أزرق وأحمر
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowCalibrator(true)}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-500 px-4 text-xs font-extrabold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
                >
                  <Palette className="h-4 w-4" />
                  <span>{me?.shirtColor ? 'تغيير لون اللبس' : 'التقاط لون لبسي'}</span>
                </button>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
                {renderTeamColumn('alpha', alphaPlayers)}
                {renderTeamColumn('bravo', bravoPlayers)}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              <div className="lg:col-span-7">
                {transport === 'p2p' ? (
                  <ServerlessPairingCard
                    camera={camera}
                    isHost={p2p.isHost}
                    connectedPeers={p2p.connectedPeers}
                    pendingOfferCode={p2p.pendingOfferCode}
                    pendingAnswerCode={p2p.pendingAnswerCode}
                    pairingBusy={p2p.pairingBusy}
                    onGenerateOffer={p2p.generateInviteOffer}
                    onAcceptAnswer={p2p.acceptGuestAnswer}
                    onClearCodes={p2p.clearPendingCodes}
                  />
                ) : (
                  <NearbyPairing roomId={snapshot.id} />
                )}
              </div>

              <aside className="lg:col-span-5 space-y-4 rounded-2xl border border-white/10 bg-[#121820]/88 p-5 backdrop-blur-md">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">إعدادات الجولة</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {MODE_LABELS[snapshot.mode].title} · {DETECT_LABELS[snapshot.detectionMode].title}
                  </p>
                </div>

                {isHost && (
                  <>
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/30 p-1">
                      {(['elimination', 'respawn'] as GameMode[]).map((m) => (
                        <button
                          key={m}
                          onClick={() => onUpdateSettings({ mode: m })}
                          className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                            snapshot.mode === m ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {MODE_LABELS[m].title}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/30 p-1">
                      {(['color', 'free'] as DetectionMode[]).map((d) => (
                        <button
                          key={d}
                          onClick={() => onUpdateSettings({ detectionMode: d })}
                          className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                            snapshot.detectionMode === d ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {DETECT_LABELS[d].title}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {isHost ? (
                  <button
                    onClick={handleStartWithCamera}
                    className="flex w-full min-h-[54px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 text-base font-extrabold text-slate-950 shadow-lg hover:bg-amber-400 active:scale-[0.98]"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    <span>افتح الكاميرا وابدأ اللعب</span>
                  </button>
                ) : (
                  <button
                    onClick={() => onToggleReady(!me?.ready)}
                    className={`flex w-full min-h-[54px] items-center justify-center rounded-xl text-base font-extrabold active:scale-[0.98] ${
                      me?.ready
                        ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                        : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    }`}
                  >
                    {me?.ready ? 'أنا جاهز (إلغاء)' : 'تأكيد الجاهزية'}
                  </button>
                )}
              </aside>
            </div>
          </div>
        ) : (
          /* Home Entry Lobby */
          <>
            <div id="play-panel" className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-6 space-y-6">
                <p className="text-sm font-semibold text-amber-400">
                  كود 5 حروف أو QR أو واتساب · دم كل واحد 100 · فريقين (1–4)
                </p>
                <h1 className="font-display text-4xl font-extrabold leading-[1.15] text-white sm:text-5xl [text-wrap:balance]">
                  العب مع أصحابك في الأوضة بالكاميرا في ثواني
                </h1>
                <p className="max-w-xl text-base leading-relaxed text-slate-300">
                  اضغط <strong className="text-white">إنشاء غرفة</strong> وابعت كود الـ 5 حروف أو رابط
                  الواتساب لأصحابك عشان يدخلوا معاك فوراً. امشي بتليفونك وصوّب الكاميرا على صاحبك اللي
                  قدامك — دم كل واحد 100 والضربة بتوصل له مع اهتزاز وصورة الإثبات.
                </p>

                <div className="flex items-center gap-4 pt-1">
                  <img
                    src={ASSETS.operatorAvatar}
                    alt="صورة المقاتل"
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-2xl object-cover border border-amber-400/40 shrink-0"
                  />
                  <div className="flex-1 max-w-xs">
                    <label htmlFor="player-name" className="block text-xs font-semibold text-slate-400 mb-1.5">
                      اسمك داخل الفريق
                    </label>
                    <input
                      id="player-name"
                      type="text"
                      maxLength={18}
                      value={name}
                      onChange={(e) => persistName(e.target.value)}
                      placeholder="مثال: أحمد"
                      className="w-full min-h-[46px] rounded-xl border border-white/15 bg-[#121820]/90 px-4 text-sm font-bold text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Quick Weapon Sound Preview (All 12 Weapons) */}
                <div className="pt-1 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                    <Volume2 className="h-3.5 w-3.5 text-amber-400" />
                    <span>جرّب صوت كل الأسلحة ({WEAPON_ORDER.length} سلاح):</span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                    {WEAPON_ORDER.map((wId) => (
                      <button
                        key={wId}
                        type="button"
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.playGunshot(wId, 1);
                        }}
                        className="flex flex-col items-center justify-center rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-center transition-colors hover:border-amber-400/70 hover:bg-amber-500/15 active:scale-95"
                      >
                        <span className="text-xs font-extrabold text-white leading-tight">{WEAPONS[wId].name}</span>
                        <span className="text-[10px] text-slate-400 leading-tight mt-0.5 truncate max-w-full">
                          {WEAPONS[wId].category}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <section className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#121820]/88 p-6 backdrop-blur-md shadow-2xl space-y-5">
                {/* Transport selector: Quick 5-letter code FIRST (default!) */}
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/40 p-1">
                  <button
                    onClick={() => onChangeTransport('online')}
                    className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors ${
                      transport === 'online' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <span>غرفة بكود سريع</span>
                  </button>
                  <button
                    onClick={() => onChangeTransport('p2p')}
                    className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors ${
                      transport === 'p2p' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <WifiOff className="h-3.5 w-3.5" />
                    <span>بدون سيرفر (P2P)</span>
                  </button>
                </div>

                {/* Mode & Detection */}
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/35 p-1">
                  {(['elimination', 'respawn'] as GameMode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => setMode(m)}
                      className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                        mode === m ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {MODE_LABELS[m].title}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(['alpha', 'bravo'] as TeamId[]).map((tId) => (
                    <button
                      key={tId}
                      onClick={() => setPreferredTeam(tId)}
                      className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors ${
                        preferredTeam === tId
                          ? tId === 'alpha'
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-red-400 bg-red-500/20 text-red-200'
                          : 'border-white/10 bg-black/30 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: TEAMS[tId].color }} />
                      <span>{TEAMS[tId].name}</span>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/35 p-1">
                  {(['color', 'free'] as DetectionMode[]).map((d) => (
                    <button
                      key={d}
                      onClick={() => setDetectionMode(d)}
                      className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                        detectionMode === d ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {DETECT_LABELS[d].title}
                    </button>
                  ))}
                </div>

                {transport === 'p2p' ? (
                  <>
                    <button
                      onClick={() => p2p.createHostRoom(activeName, mode, detectionMode, preferredTeam)}
                      className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 text-base font-extrabold text-slate-950 hover:bg-emerald-400 active:scale-[0.98]"
                    >
                      <Play className="h-5 w-5 fill-current" />
                      <span>إنشاء غرفة بدون سيرفر (فوري)</span>
                    </button>

                    <div className="border-t border-white/10 pt-4 space-y-3">
                      <p className="text-xs font-semibold text-slate-300">
                        أو انضم لصاحبك (بدون سيرفر):
                      </p>

                      {!p2p.pendingAnswerCode ? (
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            dir="ltr"
                            value={offerInput}
                            onChange={(e) => setOfferInput(e.target.value)}
                            placeholder="الصق كود الدعوة..."
                            className="flex-1 min-w-[160px] min-h-[46px] rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                          />
                          <button
                            onClick={() => setShowOfferScanner(true)}
                            className="flex min-h-[46px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20"
                          >
                            <ScanLine className="h-4 w-4 text-amber-400" />
                            <span>مسح QR</span>
                          </button>
                          <button
                            disabled={p2p.pairingBusy || !offerInput.trim()}
                            onClick={() => void handleJoinOffer()}
                            className="min-h-[46px] rounded-xl bg-white/15 px-4 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-40"
                          >
                            تجهيز الرد
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/30 p-4 space-y-3">
                          <p className="text-xs font-bold text-emerald-200">
                            أظهر هذا الكود لتليفون صاحبك (المضيف) ليمسحه أو يلصقه:
                          </p>
                          <div className="flex flex-col sm:flex-row items-center gap-3">
                            {p2p.pendingAnswerCode.length <= 2900 && (
                              <div className="shrink-0 rounded-xl bg-[#f8fafc] p-2 shadow-lg">
                                <canvas ref={answerCanvasRef} className="block h-[180px] w-[180px]" />
                              </div>
                            )}
                            <div className="flex-1 flex flex-col gap-2 w-full">
                              <input
                                type="text"
                                readOnly
                                dir="ltr"
                                value={p2p.pendingAnswerCode}
                                onFocus={(e) => e.currentTarget.select()}
                                className="w-full min-h-[38px] rounded-lg border border-white/15 bg-black/50 px-2.5 text-[11px] font-mono-num text-slate-200 focus:border-emerald-400 focus:outline-none"
                              />
                              <button
                                onClick={() => void handleCopyAnswer()}
                                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-extrabold text-slate-950"
                              >
                                {answerCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                                <span>{answerCopied ? 'تم نسخ كود الرد' : 'نسخ كود الرد'}</span>
                              </button>
                              <button
                                onClick={() => p2p.clearPendingCodes()}
                                className="min-h-[38px] rounded-lg border border-white/15 text-xs text-slate-300"
                              >
                                إلغاء
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {isDevPreview && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-100">
                        <span>للعب مع أصحابك، افتح رابط اللعب العام حتى تكونوا جميعاً على نفس الغرفة.</span>
                        <a
                          href={sharedAppUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 font-extrabold text-slate-950 hover:bg-amber-300"
                        >
                          فتح الرابط العام
                        </a>
                      </div>
                    )}

                    <button
                      onClick={() => onCreateOnlineRoom(activeName, mode, detectionMode, preferredTeam)}
                      className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 text-base font-extrabold text-slate-950 hover:bg-amber-400 active:scale-[0.98]"
                    >
                      <Play className="h-5 w-5 fill-current" />
                      <span>إنشاء غرفة جديدة</span>
                    </button>

                    <div className="border-t border-white/10 pt-4">
                      <label htmlFor="room-code-input" className="block text-xs font-semibold text-slate-300 mb-2">
                        عندك رمز الغرفة أو رابطها؟ اكتبه أو الصقه أو امسح QR
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          id="room-code-input"
                          type="text"
                          value={joinCode}
                          onChange={(e) => setJoinCode(extractRoomCode(e.target.value))}
                          placeholder="K7M2P"
                          dir="ltr"
                          className="font-mono-num flex-1 min-w-[120px] min-h-[48px] rounded-xl border border-white/15 bg-black/40 px-4 text-center text-lg font-bold tracking-[0.2em] text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRoomScanner(true)}
                          className="flex min-h-[48px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20"
                          title="مسح كود QR"
                        >
                          <ScanLine className="h-4 w-4 text-amber-400" />
                          <span>QR</span>
                        </button>
                        <button
                          disabled={joinCode.trim().length < 4}
                          onClick={() => onJoinOnlineRoom(joinCode.trim(), activeName, preferredTeam)}
                          className={`min-h-[48px] rounded-xl px-6 text-sm font-extrabold disabled:opacity-40 ${
                            initialRoomCode && joinCode === initialRoomCode
                              ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                              : 'bg-white/15 border border-white/20 text-white hover:bg-white/25'
                          }`}
                        >
                          انضمام
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </section>
            </div>

            <section
              id="how-it-works"
              className="mt-14 grid grid-cols-1 gap-6 border-t border-white/10 pt-10 md:grid-cols-3"
            >
              <div>
                <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Bluetooth className="h-4 w-4 text-sky-400" />
                  <span>بخصوص البلوتوث (بصراحة)</span>
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">
                  المتصفح لا يسمح بنقل بيانات لعبة مباشرة من هاتف لهاتف بالبلوتوث وحده. لكن تقدر تفتح{' '}
                  <strong className="text-slate-200">مشاركة الإنترنت بالبلوتوث</strong> أو{' '}
                  <strong className="text-slate-200">هوت سبوت</strong> ووضع{' '}
                  <strong className="text-slate-200">بدون سيرفر</strong> يربط التليفونات ببعض مباشرة!
                </p>
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-white">ربط مباشر بكود QR</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">
                  المضيف ينشئ الغرفة فوراً بدون أي سيرفر ويظهر كود QR، صاحبك يمسحه بالكاميرا وتتربط التليفونات مباشرة.
                </p>
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-white">تصويب حقيقي ودم 100</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">
                  تمشي بتليفونك في الأوضة وتصوّب على صاحبك، ينقص دمه من 100 ويهتز تليفونه مع صورة إثبات لحظة الضربة.
                </p>
              </div>
            </section>
          </>
        )}
      </main>

      {showCalibrator && (
        <ColorCalibratorModal
          camera={camera}
          currentColor={me?.shirtColor ?? null}
          onSave={(color) => onSetShirtColor(color)}
          onClose={() => setShowCalibrator(false)}
        />
      )}

      {showOfferScanner && (
        <QrScannerModal
          title="امسح كود الدعوة من المضيف"
          camera={camera}
          onScan={(code) => void handleJoinOffer(code)}
          onClose={() => setShowOfferScanner(false)}
        />
      )}

      {showRoomScanner && (
        <QrScannerModal
          title="امسح كود QR الخاص بالغرفة"
          camera={camera}
          onScan={handleScanRoomQr}
          onClose={() => setShowRoomScanner(false)}
        />
      )}
    </div>
  );
}
