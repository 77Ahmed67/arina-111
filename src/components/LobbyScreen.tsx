import { useEffect, useState } from 'react';
import {
  Bluetooth,
  Camera,
  Check,
  Copy,
  Crown,
  LogOut,
  MapPin,
  Play,
  Users,
  VideoOff,
} from 'lucide-react';
import { MAX_TEAM_SIZE, TEAMS, type ArenaTheme, type GameMode, type RoomSnapshot, type TeamId } from '../shared/types';
import type { CameraState } from '../hooks/useCamera';
import { ASSETS } from '../lib/assets';
import { NearbyPairing } from './NearbyPairing';

interface LobbyScreenProps {
  connected: boolean;
  snapshot: RoomSnapshot | null;
  myPlayerId: string | null;
  error: string | null;
  camera: CameraState;
  initialRoomCode: string;
  onClearError: () => void;
  onCreateRoom: (name: string, mode: GameMode, arenaTheme: ArenaTheme, team?: TeamId) => void;
  onJoinRoom: (roomId: string, name: string, team?: TeamId) => void;
  onLeaveRoom: () => void;
  onToggleReady: (ready: boolean) => void;
  onSwitchTeam: (team: TeamId) => void;
  onUpdateSettings: (settings: { mode?: GameMode; arenaTheme?: ArenaTheme; useGpsPositions?: boolean }) => void;
  onStartMatch: () => void;
}

const MODE_LABELS: Record<GameMode, { title: string; desc: string }> = {
  br: { title: 'فرق باتل رويال', desc: 'تيمين (1–4 لكل تيم) · آخر فريق صامد يفوز مع الزون الأزرق' },
  dm: { title: 'قتال فرق سريع', desc: 'تيمين (1–4 لكل تيم) · أول فريق يصل لـ 20 قتلة يفوز' },
  training: { title: 'تدريب فردي', desc: 'افتح الكاميرا وجرّب التصويب ضد أهداف تدريبية' },
};

export function LobbyScreen({
  connected,
  snapshot,
  myPlayerId,
  error,
  camera,
  initialRoomCode,
  onClearError,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onToggleReady,
  onSwitchTeam,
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
  const [mode, setMode] = useState<GameMode>('br');
  const [preferredTeam, setPreferredTeam] = useState<TeamId>('alpha');
  const [arenaTheme, setArenaTheme] = useState<ArenaTheme>('desert');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (initialRoomCode) setJoinCode(initialRoomCode);
  }, [initialRoomCode]);

  const persistName = (val: string) => {
    setName(val);
    try {
      localStorage.setItem('ar_arena_player_name', val);
    } catch {
      // Ignore storage failures
    }
  };

  const activeName = name.trim() || 'مقاتل';
  const backdropUrl = (snapshot?.arenaTheme ?? arenaTheme) === 'urban' ? ASSETS.urbanArena : ASSETS.desertArena;
  const me = snapshot?.players.find((p) => p.id === myPlayerId);
  const isHost = Boolean(me && snapshot && snapshot.hostId === me.id);

  const alphaPlayers = snapshot ? snapshot.players.filter((p) => p.team === 'alpha') : [];
  const bravoPlayers = snapshot ? snapshot.players.filter((p) => p.team === 'bravo') : [];

  const handleCopyInvite = async () => {
    if (!snapshot) return;
    const url = `${window.location.origin}/?room=${snapshot.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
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

        <div className="space-y-2 min-h-[172px]">
          {teamPlayers.map((player) => (
            <div
              key={player.id}
              className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0c1015]/65 px-3 py-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={ASSETS.operatorAvatar}
                  alt={player.name}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-full object-cover border-2 shrink-0"
                  style={{ borderColor: team.color }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-white">{player.name}</span>
                    {player.isHost && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {player.id === myPlayerId ? 'أنت' : player.connected ? 'متصل' : 'انقطع مؤقتاً'}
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
          ))}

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
      {/* Live Camera Preview OR Full-Bleed Atmospheric Backdrop */}
      <video
        ref={camera.videoRef}
        playsInline
        muted
        autoPlay
        className={`fixed inset-0 h-full w-full object-cover ${
          camera.mode === 'user' ? '-scale-x-100' : ''
        } ${camera.streamActive ? 'opacity-65' : 'opacity-0 pointer-events-none'}`}
      />
      {!camera.streamActive && (
        <div className="fixed inset-0 bg-[#0c1015]">
          <img
            src={backdropUrl}
            alt="ساحة معركة الواقع المعزز"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-55"
          />
        </div>
      )}
      <div className="fixed inset-0 bg-gradient-to-b from-[#0c1015]/80 via-[#0c1015]/60 to-[#0c1015]/95" />

      {/* Top Bar Contract: Single row, 3 balanced zones */}
      <header className="relative z-20 mx-auto flex max-w-6xl items-center justify-between gap-6 px-5 py-5 sm:px-8">
        <span className="font-display text-2xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
          ساحة AR
        </span>

        <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-slate-300">
          <a href="#play-panel" className="transition-colors hover:text-white whitespace-nowrap shrink-0">
            غرف الفرق
          </a>
          <a href="#features" className="transition-colors hover:text-white whitespace-nowrap shrink-0">
            المزايا
          </a>
          <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
            {connected ? 'متصل بالسيرفر' : 'جاري الاتصال...'}
          </span>
        </nav>

        <button
          onClick={togglePreviewCamera}
          className="flex min-h-[42px] items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white backdrop-blur-md transition-colors hover:bg-white/20 whitespace-nowrap shrink-0"
        >
          {camera.streamActive ? (
            <>
              <VideoOff className="h-4 w-4 text-amber-300" />
              <span>إيقاف الكاميرا</span>
            </>
          ) : (
            <>
              <Camera className="h-4 w-4 text-amber-400" />
              <span>تجربة الكاميرا</span>
            </>
          )}
        </button>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-14 pt-5 sm:px-8 sm:pt-8">
        {error && (
          <div className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-red-500/40 bg-red-950/70 px-4 py-3 text-sm text-red-100 backdrop-blur-md">
            <span>{error}</span>
            <button onClick={onClearError} className="text-xs font-bold underline">
              إغلاق
            </button>
          </div>
        )}

        {camera.error && (
          <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-950/60 px-4 py-3 text-sm text-amber-100 backdrop-blur-md">
            {camera.error}
          </div>
        )}

        {/* Waiting Room Lobby View: 2 Teams (1-4 Players Each) + QR / Bluetooth Helper */}
        {snapshot && snapshot.phase === 'lobby' ? (
          <div className="space-y-6">
            <div className="rounded-2xl border border-white/10 bg-[#121820]/85 p-5 sm:p-6 backdrop-blur-md">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                <div>
                  <p className="text-xs font-semibold text-slate-400">غرفة فريقين (من 1 لـ 4 لاعبين لكل فريق)</p>
                  <div className="mt-1 flex items-center gap-3">
                    <span className="font-mono-num text-4xl font-bold tracking-[0.22em] text-amber-400">
                      {snapshot.id}
                    </span>
                    <span className="text-xs text-slate-400 flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      {snapshot.players.length}/8
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void handleCopyInvite()}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-white/20"
                  >
                    {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                    <span>{copied ? 'تم النسخ' : 'نسخ رابط الدعوة'}</span>
                  </button>
                  <button
                    onClick={onLeaveRoom}
                    className="flex min-h-[44px] items-center justify-center rounded-xl border border-white/10 bg-white/5 px-3 text-red-300 transition-colors hover:bg-red-500/20"
                    title="مغادرة الغرفة"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Two Teams Grid: Alpha (Blue) vs Bravo (Red) */}
              <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
                {renderTeamColumn('alpha', alphaPlayers)}
                {renderTeamColumn('bravo', bravoPlayers)}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              {/* Nearby Bluetooth & QR Pairing Panel */}
              <div className="lg:col-span-7">
                <NearbyPairing roomId={snapshot.id} />
              </div>

              {/* Host Settings & Start Button */}
              <aside className="lg:col-span-5 space-y-4 rounded-2xl border border-white/10 bg-[#121820]/85 p-5 backdrop-blur-md">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">إعدادات المباراة</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {MODE_LABELS[snapshot.mode].title} · بدون نيران صديقة داخل نفس الفريق
                  </p>
                </div>

                {isHost && (
                  <>
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-black/30 p-1">
                      {(['br', 'dm', 'training'] as GameMode[]).map((m) => (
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

                    <button
                      onClick={() => onUpdateSettings({ useGpsPositions: !snapshot.useGpsPositions })}
                      className={`flex w-full min-h-[44px] items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                        snapshot.useGpsPositions
                          ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-sky-400" />
                        <span>مزامنة الموقع GPS (للعب بالخارج)</span>
                      </span>
                      <span>{snapshot.useGpsPositions ? 'مفعّل' : 'مغلق'}</span>
                    </button>
                  </>
                )}

                <button
                  onClick={togglePreviewCamera}
                  className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-bold text-white transition-colors hover:bg-white/20"
                >
                  <Camera className="h-4 w-4 text-amber-400" />
                  <span>{camera.streamActive ? 'الكاميرا مفتوحة وجاهزة' : 'افتح الكاميرا قبل البدء'}</span>
                </button>

                {isHost ? (
                  <button
                    onClick={handleStartWithCamera}
                    className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition-colors hover:bg-amber-400 active:scale-[0.98]"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    <span>افتح الكاميرا وابدأ المعركة</span>
                  </button>
                ) : (
                  <button
                    onClick={() => onToggleReady(!me?.ready)}
                    className={`flex w-full min-h-[52px] items-center justify-center rounded-xl text-base font-extrabold transition-colors active:scale-[0.98] ${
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
                  تيمين · من 1 ضد 1 لغاية 4 ضد 4 · واقع معزز بالكاميرا
                </p>
                <h1 className="font-display text-4xl font-extrabold leading-[1.15] text-white sm:text-5xl [text-wrap:balance]">
                  معركة فريقين بالكاميرا ضد أصحابك
                </h1>
                <p className="max-w-xl text-base leading-relaxed text-slate-300">
                  اختار فريقك (الأزرق أو الأحمر، من لاعب واحد لغاية 4 لاعبين في كل فريق)،
                  اقترن مع أصحابك القريبين عبر كود QR أو بحث البلوتوث، وافتح الكاميرا لتبدأ الحرب فوراً.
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
                      اسمك داخل الساحة
                    </label>
                    <input
                      id="player-name"
                      type="text"
                      maxLength={18}
                      value={name}
                      onChange={(e) => persistName(e.target.value)}
                      placeholder="مثال: صقر الليل"
                      className="w-full min-h-[46px] rounded-xl border border-white/15 bg-[#121820]/90 px-4 text-sm font-bold text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <section className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#121820]/85 p-6 backdrop-blur-md shadow-2xl space-y-5">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h2 className="font-display text-xl font-bold text-white">إنشاء غرفة فريقين</h2>
                    <span className="text-xs text-slate-400">1–4 لكل فريق</span>
                  </div>

                  {/* Mode segmented tabs */}
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-black/35 p-1">
                    {(['br', 'dm', 'training'] as GameMode[]).map((m) => (
                      <button
                        key={m}
                        onClick={() => setMode(m)}
                        className={`min-h-[42px] rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                          mode === m
                            ? 'bg-amber-500 text-slate-950 shadow-sm'
                            : 'text-slate-300 hover:text-white hover:bg-white/5'
                        }`}
                      >
                        {MODE_LABELS[m].title}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-slate-400">{MODE_LABELS[mode].desc}</p>
                </div>

                {/* Preferred Team Selection */}
                {mode !== 'training' && (
                  <div>
                    <span className="block text-xs font-semibold text-slate-300 mb-2">اختر فريقك المبدئي</span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['alpha', 'bravo'] as TeamId[]).map((tId) => (
                        <button
                          key={tId}
                          onClick={() => setPreferredTeam(tId)}
                          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors ${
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
                  </div>
                )}

                {/* Arena fallback backdrop selector */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-300">خلفية الساحة (عند إغلاق الكاميرا)</span>
                  <div className="flex items-center gap-1 rounded-lg bg-black/35 p-1">
                    <button
                      onClick={() => setArenaTheme('desert')}
                      className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                        arenaTheme === 'desert' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      الصحراء
                    </button>
                    <button
                      onClick={() => setArenaTheme('urban')}
                      className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                        arenaTheme === 'urban' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      المدينة
                    </button>
                  </div>
                </div>

                <button
                  disabled={!connected}
                  onClick={() => {
                    if (mode === 'training') {
                      void camera.setCameraMode('environment');
                    }
                    onCreateRoom(activeName, mode, arenaTheme, preferredTeam);
                  }}
                  className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 text-base font-extrabold text-slate-950 transition-colors hover:bg-amber-400 active:scale-[0.98] disabled:opacity-50"
                >
                  <Play className="h-5 w-5 fill-current" />
                  <span>{mode === 'training' ? 'افتح الكاميرا وابدأ التدريب' : 'إنشاء غرفة ودعوة الأصحاب'}</span>
                </button>

                <div className="border-t border-white/10 pt-4">
                  <label htmlFor="room-code-input" className="block text-xs font-semibold text-slate-300 mb-2">
                    عندك رمز غرفة من صاحبك؟
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="room-code-input"
                      type="text"
                      maxLength={5}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="K7M2P"
                      dir="ltr"
                      className="font-mono-num flex-1 min-h-[48px] rounded-xl border border-white/15 bg-black/40 px-4 text-center text-lg font-bold tracking-[0.2em] text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      disabled={!connected || joinCode.trim().length < 4}
                      onClick={() => onJoinRoom(joinCode.trim(), activeName, preferredTeam)}
                      className="min-h-[48px] rounded-xl border border-white/20 bg-white/10 px-6 text-sm font-bold text-white transition-colors hover:bg-white/20 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      انضمام
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* Honest Bluetooth & Feature Strip */}
            <section
              id="features"
              className="mt-14 grid grid-cols-1 gap-6 border-t border-white/10 pt-10 md:grid-cols-3"
            >
              <div className="flex items-start gap-4">
                <img
                  src={ASSETS.airdropCrate}
                  alt="صندوق دروب"
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 rounded-xl object-cover shrink-0 border border-white/10"
                />
                <div>
                  <h3 className="font-display text-lg font-bold text-white">تيمين 1 ضد 1 لـ 4 ضد 4</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-400">
                    الفريق الأزرق ضد الفريق الأحمر مع منع النيران الصديقة ونقاط قتل جماعية وصناديق دروب.
                  </p>
                </div>
              </div>

              <div>
                <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Bluetooth className="h-4 w-4 text-sky-400" />
                  <span>بلوتوث واقتران قريب</span>
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">
                  يتضمن بحث بلوتوث وكود QR للدخول السريع. ولأن متصفحات الويب تمنع نقل بيانات اللعب مباشرة بالبلوتوث بين هاتفين، تعمل المزامنة فوراً عبر الغرفة (هوت سبوت أو Wi-Fi).
                </p>
              </div>

              <div>
                <h3 className="font-display text-lg font-bold text-white">كاميرا AR تفتح تلقائياً</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">
                  بمجرد بدء المعركة تفتح الكاميرا الخلفية تلقائياً مع جيروسكوب الهاتف لرصد فريق الخصم في محيطك.
                </p>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
