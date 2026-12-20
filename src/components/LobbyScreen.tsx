import { useEffect, useState } from 'react';
import {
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
import type { ArenaTheme, GameMode, RoomSnapshot } from '../shared/types';
import type { CameraState } from '../hooks/useCamera';
import { ASSETS } from '../lib/assets';

interface LobbyScreenProps {
  connected: boolean;
  snapshot: RoomSnapshot | null;
  myPlayerId: string | null;
  error: string | null;
  camera: CameraState;
  initialRoomCode: string;
  onClearError: () => void;
  onCreateRoom: (name: string, mode: GameMode, arenaTheme: ArenaTheme) => void;
  onJoinRoom: (roomId: string, name: string) => void;
  onLeaveRoom: () => void;
  onToggleReady: (ready: boolean) => void;
  onUpdateSettings: (settings: { mode?: GameMode; arenaTheme?: ArenaTheme; useGpsPositions?: boolean }) => void;
  onStartMatch: () => void;
}

const MODE_LABELS: Record<GameMode, { title: string; desc: string }> = {
  br: { title: 'باتل رويال', desc: 'آخر صامد يفوز مع انكماش المنطقة الزرقاء' },
  dm: { title: 'قتال سريع', desc: 'جولة 3 دقائق مع عودة فورية للقتال' },
  training: { title: 'تدريب فردي', desc: 'جرّب الكاميرا والتصويب ضد أهداف تدريبية' },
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

  const handleStartWithCamera = async (action: () => void) => {
    if (!camera.streamActive && camera.mode === 'backdrop') {
      // Keep user choice if they already toggled camera on; don't force block start
    }
    action();
  };

  const togglePreviewCamera = () => {
    if (camera.streamActive) {
      void camera.setCameraMode('backdrop');
    } else {
      void camera.setCameraMode('environment');
    }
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
            العب الآن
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

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-14 pt-6 sm:px-8 sm:pt-10">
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

        {/* Waiting Room Lobby View */}
        {snapshot && snapshot.phase === 'lobby' ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
            <section className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#121820]/85 p-6 backdrop-blur-md">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                <div>
                  <p className="text-xs font-semibold text-slate-400">رمز الغرفة لمشاركته مع أصحابك</p>
                  <p className="font-mono-num mt-1 text-4xl font-bold tracking-[0.22em] text-amber-400">
                    {snapshot.id}
                  </p>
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

              <div className="mt-5 flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                  <Users className="h-5 w-5 text-amber-400" />
                  <span>اللاعبون المتصلون</span>
                </h2>
                <span className="font-mono-num text-xs text-slate-400">
                  {snapshot.players.length} / 12
                </span>
              </div>

              <div className="mt-4 divide-y divide-white/5 rounded-xl border border-white/10 bg-black/25">
                {snapshot.players.map((player) => (
                  <div key={player.id} className="flex items-center justify-between px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={ASSETS.operatorAvatar}
                        alt={player.name}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full object-cover border-2"
                        style={{ borderColor: player.color }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-bold text-white">{player.name}</span>
                          {player.isHost && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                        </div>
                        <span className="text-xs text-slate-400">
                          {player.id === myPlayerId ? 'أنت' : player.connected ? 'متصل الآن' : 'انقطع مؤقتاً'}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        player.ready || player.isHost ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {player.isHost ? 'المضيف' : player.ready ? 'جاهز' : 'قيد الانتظار'}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <aside className="lg:col-span-5 space-y-5 rounded-2xl border border-white/10 bg-[#121820]/85 p-6 backdrop-blur-md">
              <div>
                <h3 className="font-display text-lg font-bold text-white">إعدادات الجولة</h3>
                <p className="mt-1 text-xs text-slate-400">
                  {MODE_LABELS[snapshot.mode].title} · {snapshot.arenaTheme === 'urban' ? 'أسطح المدينة' : 'الموقع الصحراوي'}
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
                    className={`flex w-full min-h-[46px] items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-bold transition-colors ${
                      snapshot.useGpsPositions
                        ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-sky-400" />
                      <span>مزامنة الموقع الحقيقي GPS (للعب بالخارج)</span>
                    </span>
                    <span>{snapshot.useGpsPositions ? 'مفعّل' : 'مغلق'}</span>
                  </button>
                </>
              )}

              <button
                onClick={togglePreviewCamera}
                className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-bold text-white transition-colors hover:bg-white/20"
              >
                <Camera className="h-4 w-4 text-amber-400" />
                <span>{camera.streamActive ? 'الكاميرا مفتوحة وجاهزة' : 'افتح الكاميرا قبل البدء'}</span>
              </button>

              {isHost ? (
                <button
                  onClick={() => void handleStartWithCamera(onStartMatch)}
                  className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition-colors hover:bg-amber-400 active:scale-[0.98]"
                >
                  <Play className="h-5 w-5 fill-current" />
                  <span>ابدأ المعركة الآن</span>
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
        ) : (
          /* Home Entry Lobby */
          <>
            <div id="play-panel" className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-6 space-y-6">
                <p className="text-sm font-semibold text-amber-400">
                  واقع معزز مباشر · غرف أونلاين · قتال 360 درجة
                </p>
                <h1 className="font-display text-4xl font-extrabold leading-[1.15] text-white sm:text-5xl [text-wrap:balance]">
                  معركة بقاء حقيقية أمامك بالكاميرا مع أصحابك
                </h1>
                <p className="max-w-xl text-base leading-relaxed text-slate-300">
                  أنشئ غرفة في ثوانٍ، شارك الكود مع شلتك، افتح الكاميرا ولفّ حولك لرصد الخصوم
                  وصناديق الدروب الحمراء قبل أن ينكمش الزون الأزرق.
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

              <section className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#121820]/85 p-6 backdrop-blur-md shadow-2xl space-y-6">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h2 className="font-display text-xl font-bold text-white">إنشاء غرفة جديدة</h2>
                    <span className="text-xs text-slate-400">حتى 12 لاعب</span>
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
                  onClick={() => onCreateRoom(activeName, mode, arenaTheme)}
                  className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 text-base font-extrabold text-slate-950 transition-colors hover:bg-amber-400 active:scale-[0.98] disabled:opacity-50"
                >
                  <Play className="h-5 w-5 fill-current" />
                  <span>{mode === 'training' ? 'ابدأ التدريب فوراً' : 'إنشاء غرفة ودعوة الأصحاب'}</span>
                </button>

                <div className="border-t border-white/10 pt-5">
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
                      onClick={() => onJoinRoom(joinCode.trim(), activeName)}
                      className="min-h-[48px] rounded-xl border border-white/20 bg-white/10 px-6 text-sm font-bold text-white transition-colors hover:bg-white/20 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      انضمام
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* Quiet 3-column tactical feature strip */}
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
                  <h3 className="font-display text-lg font-bold text-white">دروب وقناصة AWM</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-400">
                    صوّب وأطلق على صناديق الدروب الزرقاء ذات الدخان الأحمر لتفتح درعاً كاملاً أو قناصة AWM.
                  </p>
                </div>
              </div>

              <div>
                <h3 className="font-display text-lg font-bold text-white">كاميرا AR وجيروسكوب</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">
                  العب بكاميرا الجوال الخلفية مع دوران 360 درجة، أو على الكمبيوتر بالماوس و WASD مع خلفية تكتيكية.
                </p>
              </div>

              <div>
                <h3 className="font-display text-lg font-bold text-white">زون أزرق متقلص</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">
                  تماماً مثل الباتل رويال: المنطقة الآمنة تضيق باستمرار لإجبار كل المقاتلين على المواجهة الأخيرة.
                </p>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
