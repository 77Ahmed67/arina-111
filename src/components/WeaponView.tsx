import { useEffect, useState } from 'react';
import type { WeaponId } from '../shared/types';

interface WeaponViewProps {
  weaponId: WeaponId;
  recoilKey: number;
  muzzleKey: number;
  isReloading: boolean;
  ads: boolean;
}

interface EjectedShell {
  id: number;
  driftX: number;
  rot: number;
}

export function WeaponView({ weaponId, recoilKey, muzzleKey, isReloading, ads }: WeaponViewProps) {
  const [shells, setShells] = useState<EjectedShell[]>([]);
  const [showFlash, setShowFlash] = useState(false);
  const [flashRot, setFlashRot] = useState(0);

  // Trigger jagged muzzle flash, gunsmoke, and flying brass shell on every shot
  useEffect(() => {
    if (muzzleKey <= 0) return;
    setFlashRot(Math.floor(Math.random() * 360));
    setShowFlash(true);
    const flashTimer = window.setTimeout(() => setShowFlash(false), weaponId === 'awm' ? 110 : 72);

    const newShell: EjectedShell = {
      id: muzzleKey,
      driftX: 60 + Math.random() * 65,
      rot: 320 + Math.random() * 340,
    };
    setShells((prev) => [...prev.slice(-4), newShell]);
    const shellTimer = window.setTimeout(() => {
      setShells((prev) => prev.filter((s) => s.id !== newShell.id));
    }, 520);

    return () => {
      window.clearTimeout(flashTimer);
      window.clearTimeout(shellTimer);
    };
  }, [muzzleKey, weaponId]);

  if (ads && weaponId === 'awm') {
    return null;
  }

  return (
    <div
      className={`pointer-events-none select-none transition-all duration-150 ${
        ads
          ? 'absolute bottom-[-22px] left-1/2 -translate-x-1/2 scale-[0.86] opacity-90 w-[300px] sm:w-[390px]'
          : 'absolute bottom-[-18px] right-[-10px] sm:right-4 w-[285px] sm:w-[385px] md:w-[440px]'
      } ${isReloading ? 'translate-y-16 rotate-[-22deg] opacity-85' : ''}`}
      aria-hidden="true"
    >
      <div
        key={recoilKey}
        className={`relative ${recoilKey > 0 ? 'animate-recoil' : ''}`}
      >
        {/* Multi-petal jagged incandescent muzzle blast */}
        {showFlash && (
          <div
            className="pointer-events-none absolute left-[5%] top-[24%] z-30 -translate-x-1/2 -translate-y-1/2"
            style={{ transform: `translate(-50%, -50%) rotate(${flashRot}deg)` }}
          >
            <svg viewBox="0 0 180 180" className={weaponId === 'awm' ? 'h-40 w-40' : 'h-28 w-28'}>
              <defs>
                <radialGradient id="flashGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
                  <stop offset="28%" stopColor="#fef08a" stopOpacity="0.95" />
                  <stop offset="58%" stopColor="#f97316" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#ea580c" stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx="90" cy="90" r="82" fill="url(#flashGlow)" />
              {/* Starburst flame petals */}
              <path
                d="M90 12 L103 68 L156 38 L115 84 L174 96 L112 106 L142 152 L92 118 L52 164 L74 110 L14 96 L72 80 L40 34 L82 68 Z"
                fill="#fde047"
                fillOpacity="0.92"
              />
              <path
                d="M90 42 L99 77 L134 62 L106 90 L138 108 L98 104 L92 138 L82 105 L46 112 L74 90 L52 60 L82 77 Z"
                fill="#ffffff"
              />
            </svg>
          </div>
        )}

        {/* Rising translucent gunsmoke wisp after firing */}
        {muzzleKey > 0 && (
          <div
            key={`smoke-${muzzleKey}`}
            className="pointer-events-none absolute left-[6%] top-[16%] z-20 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-200/30 blur-xl animate-ping"
            style={{ animationDuration: '520ms', animationIterationCount: 1 }}
          />
        )}

        {/* Ejected spinning brass shell casings */}
        {shells.map((sh) => (
          <div
            key={sh.id}
            className="pointer-events-none absolute left-[62%] top-[28%] z-30 h-2.5 w-6 rounded-[2px] border border-amber-900/50 bg-gradient-to-b from-amber-200 via-amber-400 to-amber-700 shadow-sm transition-all duration-500 ease-out"
            style={{
              transform: `translate(${sh.driftX}px, -46px) rotate(${sh.rot}deg)`,
              opacity: 0,
              animation: 'shell-eject 460ms cubic-bezier(0.2, 0.7, 0.4, 1) forwards',
            }}
          />
        ))}

        {/* === M416: Detailed Anodized Metal & FDE Tactical Carbine === */}
        {weaponId === 'm416' && (
          <svg viewBox="0 0 480 220" className="w-full h-auto drop-shadow-[0_22px_28px_rgba(0,0,0,0.75)]">
            <defs>
              <linearGradient id="m4Steel" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#64748b" />
                <stop offset="16%" stopColor="#334155" />
                <stop offset="55%" stopColor="#1e2530" />
                <stop offset="100%" stopColor="#0f1318" />
              </linearGradient>
              <linearGradient id="m4Fde" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#cbb28b" />
                <stop offset="28%" stopColor="#a08862" />
                <stop offset="76%" stopColor="#6e5a3e" />
                <stop offset="100%" stopColor="#463927" />
              </linearGradient>
              <linearGradient id="m4Barrel" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#475569" />
                <stop offset="45%" stopColor="#1e242c" />
                <stop offset="100%" stopColor="#0b0e12" />
              </linearGradient>
              <linearGradient id="opticGlass" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#0c1015" stopOpacity="0.88" />
              </linearGradient>
            </defs>

            {/* Flash hider & muzzle brake slots */}
            <rect x="10" y="64" width="26" height="16" rx="2" fill="url(#m4Barrel)" stroke="#090c10" strokeWidth="1.5" />
            <path d="M15 67v10M21 67v10M27 67v10" stroke="#0b0e12" strokeWidth="2.5" />
            {/* Barrel + gas block */}
            <rect x="34" y="67" width="84" height="10" fill="url(#m4Barrel)" />
            <path d="M84 55 L100 55 L104 82 L84 82 Z" fill="url(#m4Steel)" stroke="#0c1015" strokeWidth="1.5" />
            <rect x="89" y="42" width="5" height="14" fill="#1e2530" />

            {/* FDE Quad-rail Handguard with cooling vents */}
            <rect x="106" y="54" width="128" height="34" rx="4" fill="url(#m4Fde)" stroke="#231c13" strokeWidth="1.8" />
            <path d="M108 54 L232 54" stroke="#e2d1b3" strokeWidth="1.2" opacity="0.55" />
            {/* Top Picatinny Rail teeth */}
            <path d="M110 50h120" stroke="#2c2419" strokeWidth="4" strokeDasharray="6 4" />
            {/* M-LOK vent slots */}
            {[122, 148, 174, 200].map((vx) => (
              <rect key={vx} x={vx} y="65" width="18" height="11" rx="3" fill="#1a1f26" opacity="0.85" />
            ))}
            {/* Vertical polymer foregrip */}
            <path d="M158 88 L178 88 L181 138 L160 140 Z" fill="#1c222b" stroke="#090b0f" strokeWidth="1.5" />
            <path d="M161 98h18M161 108h18M161 118h18M162 128h17" stroke="#334155" strokeWidth="1.2" />

            {/* Upper & Lower Receiver */}
            <path d="M232 52 L346 52 L352 94 L232 94 Z" fill="url(#m4Steel)" stroke="#090c10" strokeWidth="1.8" />
            <path d="M234 54 L344 54" stroke="#94a3b8" strokeWidth="1.2" opacity="0.5" />
            {/* Top receiver picatinny rail */}
            <path d="M236 48h104" stroke="#1e2530" strokeWidth="4" strokeDasharray="6 4" />
            {/* Ejection port + dust cover */}
            <rect x="266" y="60" width="38" height="12" rx="1.5" fill={showFlash ? '#fbbf24' : '#0b0e12'} stroke="#475569" strokeWidth="1" />
            <rect x="266" y="74" width="38" height="3" fill="#334155" />
            {/* Forward assist & pins */}
            <circle cx="322" cy="64" r="4.5" fill="#1e2530" stroke="#64748b" strokeWidth="1" />
            <circle cx="246" cy="84" r="2.2" fill="#94a3b8" />
            <circle cx="312" cy="84" r="2.2" fill="#94a3b8" />
            {/* Fire selector switch */}
            <path d="M312 84 L322 76" stroke="#cbd5e1" strokeWidth="2.5" strokeLinecap="round" />

            {/* Holographic EOTech Optic Sight */}
            <rect x="252" y="23" width="58" height="27" rx="4" fill="#18202a" stroke="#475569" strokeWidth="1.8" />
            <rect x="261" y="28" width="40" height="15" rx="2" fill="url(#opticGlass)" stroke="#64748b" strokeWidth="1" />
            <circle cx="281" cy="35.5" r="4" fill="none" stroke="#ef4444" strokeWidth="1.2" />
            <circle cx="281" cy="35.5" r="1.4" fill="#ef4444" />
            <rect x="249" y="46" width="64" height="5" fill="#0d1116" />

            {/* Curved PMAG Magazine */}
            <path d="M238 92 L272 92 L254 172 L218 166 Z" fill="#1d2229" stroke="#090b0f" strokeWidth="1.8" />
            <path d="M236 108 L266 112 M230 128 L260 132 M224 148 L254 152" stroke="#334155" strokeWidth="1.5" />
            {/* Trigger guard & curved trigger */}
            <path d="M286 94 L310 94 L306 112 L284 112 Z" fill="none" stroke="#181f28" strokeWidth="3.5" />
            <path d="M298 94 Q295 103 299 109" fill="none" stroke="#cbd5e1" strokeWidth="2" />
            {/* Stippled Pistol Grip */}
            <path d="M312 92 L342 92 L366 162 L332 168 Z" fill="#1a2027" stroke="#090b0f" strokeWidth="1.8" />
            <path d="M322 108 L338 156 M332 104 L348 152" stroke="#334155" strokeWidth="1.5" strokeDasharray="3 4" />

            {/* Buffer Tube & FDE Adjustable Stock */}
            <rect x="348" y="56" width="54" height="16" fill="url(#m4Steel)" />
            <path d="M372 52 L462 56 L466 118 L428 112 L418 94 L368 88 Z" fill="url(#m4Fde)" stroke="#261f15" strokeWidth="1.8" />
            <rect x="456" y="56" width="12" height="63" rx="2" fill="#13171d" />
            <rect x="400" y="66" width="38" height="14" rx="2" fill="#2b2319" opacity="0.55" />
          </svg>
        )}

        {/* === AKM: Heavy Milled Steel & Rich Walnut Wood Grain === */}
        {weaponId === 'akm' && (
          <svg viewBox="0 0 480 220" className="w-full h-auto drop-shadow-[0_22px_28px_rgba(0,0,0,0.78)]">
            <defs>
              <linearGradient id="akWoodG" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#c27438" />
                <stop offset="35%" stopColor="#934f21" />
                <stop offset="78%" stopColor="#653312" />
                <stop offset="100%" stopColor="#3d1e0a" />
              </linearGradient>
              <linearGradient id="akMetal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6b7280" />
                <stop offset="22%" stopColor="#374151" />
                <stop offset="68%" stopColor="#1c2128" />
                <stop offset="100%" stopColor="#0d1014" />
              </linearGradient>
              <linearGradient id="akMag" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#85451d" />
                <stop offset="55%" stopColor="#5c2d11" />
                <stop offset="100%" stopColor="#2e1608" />
              </linearGradient>
            </defs>

            {/* Slanted muzzle brake */}
            <polygon points="8,56 32,61 30,78 8,75" fill="url(#akMetal)" stroke="#090c10" strokeWidth="1.5" />
            {/* Barrel + cleaning rod */}
            <rect x="30" y="64" width="98" height="10" fill="url(#akMetal)" />
            <rect x="36" y="77" width="88" height="3" fill="#4b5563" />
            {/* Tall Front Sight Tower */}
            <path d="M40 64 L46 34 L56 34 L58 64 Z" fill="#1c2128" stroke="#090b0e" strokeWidth="1.4" />
            <line x1="51" y1="44" x2="51" y2="62" stroke="#94a3b8" strokeWidth="1.5" />
            {/* Gas block */}
            <path d="M100 50 L118 50 L122 72 L100 72 Z" fill="url(#akMetal)" stroke="#090b0e" strokeWidth="1.4" />

            {/* Upper & Lower Walnut Handguard with grain */}
            <rect x="118" y="50" width="98" height="15" rx="3" fill="url(#akWoodG)" stroke="#2b1608" strokeWidth="1.5" />
            <rect x="118" y="67" width="104" height="24" rx="4" fill="url(#akWoodG)" stroke="#2b1608" strokeWidth="1.8" />
            <path d="M126 74 Q165 71 214 76 M126 83 Q168 86 214 82" fill="none" stroke="#3e1e09" strokeWidth="1.2" opacity="0.55" />
            <rect x="150" y="73" width="38" height="6" rx="2" fill="#2d1607" opacity="0.5" />

            {/* Stamped Steel Receiver & Ribbed Dust Cover */}
            <path d="M220 48 L352 48 L358 92 L220 92 Z" fill="url(#akMetal)" stroke="#090b0e" strokeWidth="2" />
            <path d="M224 51 L348 51" stroke="#9ca3af" strokeWidth="1.4" opacity="0.48" />
            {/* Dust cover ribs */}
            {[258, 280, 302, 324].map((rx) => (
              <line key={rx} x1={rx} y1="50" x2={rx} y2="66" stroke="#11151a" strokeWidth="3" />
            ))}
            {/* Charging handle & bolt carrier */}
            <rect x="242" y="65" width="60" height="10" rx="2" fill={showFlash ? '#fde047' : '#4b5563'} stroke="#11151a" strokeWidth="1" />
            <rect x="284" y="67" width="14" height="7" rx="2" fill="#d1d5db" />
            {/* Rivets & safety lever */}
            <circle cx="232" cy="80" r="2.2" fill="#9ca3af" />
            <circle cx="338" cy="80" r="2.2" fill="#9ca3af" />
            <path d="M312 72 L346 84" stroke="#6b7280" strokeWidth="4" strokeLinecap="round" />

            {/* Side-mounted Red Dot Optic */}
            <rect x="266" y="25" width="46" height="21" rx="3" fill="#171d24" stroke="#475569" strokeWidth="1.6" />
            <circle cx="289" cy="35.5" r="2.2" fill="#f59e0b" />
            <rect x="282" y="46" width="14" height="6" fill="#0d1116" />

            {/* Iconic Curved Bakelite Banana Magazine */}
            <path
              d="M232 90 L268 90 C258 134 242 168 208 196 L176 178 C206 152 222 124 232 90 Z"
              fill="url(#akMag)"
              stroke="#1f0f05"
              strokeWidth="2"
            />
            <path d="M228 118 L256 126 M214 148 L242 158" stroke="#3b1d0b" strokeWidth="1.8" opacity="0.65" />

            {/* Checkered Grip */}
            <path d="M318 90 L346 90 L370 162 L334 168 Z" fill="url(#akWoodG)" stroke="#2b1608" strokeWidth="1.8" />
            {/* Trigger guard */}
            <path d="M294 92 L316 92 L312 110 L292 110 Z" fill="none" stroke="#151a20" strokeWidth="3.5" />

            {/* Classic Walnut Buttstock */}
            <path d="M352 54 L468 72 L468 134 L354 90 Z" fill="url(#akWoodG)" stroke="#2b1608" strokeWidth="2" />
            <path d="M360 66 Q410 78 462 88 M360 80 Q408 98 462 116" fill="none" stroke="#3d1d08" strokeWidth="1.3" opacity="0.5" />
            <rect x="461" y="72" width="10" height="63" rx="2" fill="#181c22" />
          </svg>
        )}

        {/* === UMP45: Matte Tactical Polymer SMG with Suppressor Silhouette === */}
        {weaponId === 'ump45' && (
          <svg viewBox="0 0 460 220" className="w-full h-auto drop-shadow-[0_22px_28px_rgba(0,0,0,0.75)]">
            <defs>
              <linearGradient id="umpBody" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4b5563" />
                <stop offset="28%" stopColor="#262d36" />
                <stop offset="100%" stopColor="#11151b" />
              </linearGradient>
            </defs>
            {/* Tactical Suppressor / Heavy Muzzle */}
            <rect x="36" y="60" width="90" height="22" rx="4" fill="#181f27" stroke="#334155" strokeWidth="1.6" />
            <path d="M44 62h74" stroke="#64748b" strokeWidth="1" opacity="0.5" />
            {/* Receiver */}
            <rect x="122" y="50" width="214" height="44" rx="6" fill="url(#umpBody)" stroke="#0b0e12" strokeWidth="2" />
            <path d="M132 53 L326 53" stroke="#94a3b8" strokeWidth="1.2" opacity="0.45" />
            <path d="M138 46h174" stroke="#181e26" strokeWidth="4" strokeDasharray="7 5" />
            {/* Ejection port */}
            <rect x="220" y="58" width="44" height="12" rx="2" fill={showFlash ? '#fbbf24' : '#0b0f14'} />
            {/* Side cooling vents */}
            {[140, 162, 184].map((vx) => (
              <rect key={vx} x={vx} y="65" width="14" height="9" rx="2" fill="#0d1117" />
            ))}
            {/* Micro Red Dot */}
            <rect x="218" y="27" width="48" height="20" rx="3" fill="#161d26" stroke="#475569" strokeWidth="1.6" />
            <circle cx="242" cy="37" r="2.2" fill="#38bdf8" />
            {/* Straight .45 ACP Mag */}
            <path d="M204 94 L232 94 L220 184 L190 180 Z" fill="#151b22" stroke="#090c10" strokeWidth="1.8" />
            <path d="M204 114 L226 116 M199 138 L222 140 M194 162 L218 164" stroke="#334155" strokeWidth="1.2" />
            {/* Angled Grip & Pistol Grip */}
            <rect x="148" y="94" width="18" height="38" rx="3" fill="#151a22" stroke="#090c10" strokeWidth="1.5" />
            <path d="M294 94 L322 94 L344 162 L310 168 Z" fill="#181e26" stroke="#090c10" strokeWidth="1.8" />
            {/* Skeleton Folding Stock */}
            <path d="M336 56 L442 56 L442 104 L420 104 L420 68 L336 68 Z" fill="#1d242d" stroke="#090c10" strokeWidth="1.8" />
            <path d="M336 86 L422 98 L420 110 L336 98 Z" fill="#1d242d" stroke="#090c10" strokeWidth="1.6" />
          </svg>
        )}

        {/* === AWM: .338 Lapua Magnum Precision Sniper with 8x Scope & Olive Chassis === */}
        {weaponId === 'awm' && (
          <svg viewBox="0 0 500 220" className="w-full h-auto drop-shadow-[0_24px_30px_rgba(0,0,0,0.82)]">
            <defs>
              <linearGradient id="awmChassis" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#778a5b" />
                <stop offset="35%" stopColor="#55663e" />
                <stop offset="85%" stopColor="#333e24" />
                <stop offset="100%" stopColor="#1e2515" />
              </linearGradient>
              <linearGradient id="awmTube" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#64748b" />
                <stop offset="28%" stopColor="#26303c" />
                <stop offset="100%" stopColor="#0d1116" />
              </linearGradient>
            </defs>

            {/* Long Fluted Sniper Barrel + Heavy Muzzle Brake */}
            <rect x="6" y="61" width="26" height="19" rx="2" fill="#11161d" stroke="#334155" strokeWidth="1.2" />
            <path d="M12 64v13M20 64v13" stroke="#050709" strokeWidth="3" />
            <rect x="30" y="65" width="166" height="11" fill="url(#awmTube)" />
            <line x1="40" y1="68" x2="188" y2="68" stroke="#94a3b8" strokeWidth="1" opacity="0.45" />

            {/* Bipod folded under handguard */}
            <path d="M108 88 L178 96 L176 102 L106 94 Z" fill="#161c23" stroke="#334155" strokeWidth="1" />

            {/* Massive 8x Optical Scope + Knurled Turrets */}
            <rect x="184" y="21" width="154" height="25" rx="6" fill="url(#awmTube)" stroke="#090c10" strokeWidth="1.6" />
            <rect x="164" y="14" width="28" height="39" rx="4" fill="#151b22" stroke="#475569" strokeWidth="1.5" />
            <rect x="332" y="17" width="24" height="33" rx="4" fill="#151b22" stroke="#475569" strokeWidth="1.5" />
            {/* Scope lens reflection */}
            <ellipse cx="164" cy="33.5" rx="3" ry="16" fill="#38bdf8" opacity="0.55" />
            {/* Elevation Turret */}
            <rect x="252" y="8" width="18" height="15" rx="2" fill="#334155" stroke="#0b0e12" strokeWidth="1.2" />
            {/* Scope rings */}
            <rect x="218" y="44" width="12" height="18" fill="#10151b" />
            <rect x="294" y="44" width="12" height="18" fill="#10151b" />

            {/* Olive-Drab AI Accuracy International Thumbhole Chassis */}
            <path
              d="M128 66 L202 62 L352 62 L478 72 L482 126 L444 126 L422 108 L360 100 L338 158 L302 158 L314 102 L128 92 Z"
              fill="url(#awmChassis)"
              stroke="#1b2212"
              strokeWidth="2"
            />
            <path d="M134 68 L348 64" stroke="#a3b883" strokeWidth="1.2" opacity="0.45" />
            {/* Thumbhole cutout */}
            <ellipse cx="386" cy="96" rx="22" ry="12" fill="#0c1015" opacity="0.88" />
            {/* Cheek rest & recoil pad */}
            <rect x="406" y="54" width="44" height="14" rx="4" fill="#161b22" />
            <rect x="472" y="72" width="14" height="55" rx="2" fill="#12161c" />
            {/* Heavy .338 Magazine */}
            <rect x="242" y="92" width="38" height="36" rx="3" fill="#181e26" stroke="#090c10" strokeWidth="1.6" />
            {/* Chrome Bolt Handle */}
            <path d="M298 66 L320 88" stroke="#e2e8f0" strokeWidth="5" strokeLinecap="round" />
            <circle cx="322" cy="90" r="6" fill="#94a3b8" stroke="#1e293b" strokeWidth="1.5" />
          </svg>
        )}
      </div>
    </div>
  );
}

export function ScopeOverlay({ weaponId, ads }: { weaponId: WeaponId; ads: boolean }) {
  if (!ads) return null;

  if (weaponId === 'awm') {
    return (
      <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at center, transparent 0%, transparent 32%, rgba(6,8,12,0.94) 34%, rgba(3,5,8,0.99) 100%)',
          }}
        />
        <div className="relative h-[min(68vw,68vh)] w-[min(68vw,68vh)] rounded-full border-4 border-[#1e2631] shadow-[inset_0_0_50px_rgba(0,0,0,0.8)]">
          {/* Subtle lens glass sheen */}
          <div
            className="absolute inset-0 rounded-full opacity-25"
            style={{
              background:
                'linear-gradient(135deg, rgba(186,230,253,0.4) 0%, transparent 38%, transparent 72%, rgba(251,191,36,0.18) 100%)',
            }}
          />
          <div className="absolute left-0 right-0 top-1/2 h-[1.5px] -translate-y-1/2 bg-black/90" />
          <div className="absolute bottom-0 top-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-black/90" />
          <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_10px_#ef4444]" />
          {[-24, -16, -8, 8, 16, 24].map((pct) => (
            <span
              key={`h-${pct}`}
              className="absolute top-1/2 h-2.5 w-[1.5px] -translate-y-1/2 bg-black/90"
              style={{ left: `${50 + pct}%` }}
            />
          ))}
          {[-24, -16, -8, 8, 16, 24].map((pct) => (
            <span
              key={`v-${pct}`}
              className="absolute left-1/2 h-[1.5px] w-2.5 -translate-x-1/2 bg-black/90"
              style={{ top: `${50 + pct}%` }}
            />
          ))}
          <span className="font-mono-num absolute bottom-5 left-1/2 -translate-x-1/2 text-xs font-bold tracking-widest text-amber-300/90">
            8x
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
      <div className="relative h-36 w-36 rounded-2xl border-2 border-[#1f2937]/85 bg-sky-200/[0.04] shadow-[0_0_24px_rgba(0,0,0,0.45)] flex items-center justify-center">
        <div className="h-8 w-8 rounded-full border border-red-500/80 flex items-center justify-center shadow-[0_0_10px_rgba(239,68,68,0.5)]">
          <div className="h-1.5 w-1.5 rounded-full bg-red-500" />
        </div>
      </div>
    </div>
  );
}
