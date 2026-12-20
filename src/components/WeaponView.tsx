import type { WeaponId } from '../shared/types';

interface WeaponViewProps {
  weaponId: WeaponId;
  recoilKey: number;
  muzzleKey: number;
  isReloading: boolean;
  ads: boolean;
}

export function WeaponView({ weaponId, recoilKey, muzzleKey, isReloading, ads }: WeaponViewProps) {
  if (ads && weaponId === 'awm') {
    return null;
  }

  return (
    <div
      className={`pointer-events-none select-none transition-transform duration-150 ${
        ads
          ? 'absolute bottom-[-18px] left-1/2 -translate-x-1/2 scale-[0.82] opacity-85'
          : 'absolute bottom-[-22px] right-[-18px] sm:right-6 w-[250px] sm:w-[340px] md:w-[390px]'
      } ${isReloading ? 'translate-y-12 rotate-[-18deg] opacity-80' : ''}`}
      aria-hidden="true"
    >
      <div key={recoilKey} className={recoilKey > 0 ? 'animate-recoil' : ''}>
        {muzzleKey > 0 && (
          <div
            key={muzzleKey}
            className="animate-muzzle absolute left-[8%] top-[12%] z-20 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(255,250,210,0.98) 0%, rgba(251,191,36,0.85) 32%, rgba(249,115,22,0.4) 62%, rgba(249,115,22,0) 78%)',
            }}
          />
        )}

        {weaponId === 'm416' && (
          <svg viewBox="0 0 420 210" className="w-full h-auto drop-shadow-[0_18px_24px_rgba(0,0,0,0.65)]">
            <defs>
              <linearGradient id="m4metal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3c4654" />
                <stop offset="50%" stopColor="#202730" />
                <stop offset="100%" stopColor="#12171d" />
              </linearGradient>
              <linearGradient id="m4tan" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a08968" />
                <stop offset="100%" stopColor="#6c593f" />
              </linearGradient>
            </defs>
            {/* Barrel & muzzle */}
            <rect x="18" y="64" width="110" height="10" rx="2" fill="#171d24" />
            <rect x="10" y="61" width="18" height="16" rx="2" fill="#0d1116" />
            {/* Rail handguard */}
            <rect x="92" y="54" width="128" height="28" rx="4" fill="url(#m4tan)" stroke="#1a1f26" strokeWidth="2" />
            <path d="M108 62h92M108 74h92" stroke="#4a3d2b" strokeWidth="2" strokeDasharray="8 6" />
            {/* Upper receiver */}
            <path d="M214 52 L322 52 L330 88 L214 88 Z" fill="url(#m4metal)" stroke="#0e1217" strokeWidth="2" />
            {/* Holographic sight */}
            <rect x="242" y="32" width="44" height="20" rx="3" fill="#182029" stroke="#3c4654" strokeWidth="2" />
            <rect x="252" y="36" width="24" height="10" rx="1" fill="#0b1016" />
            <circle cx="264" cy="41" r="2.2" fill="#ef4444" />
            {/* Curved Magazine */}
            <path d="M222 86 L252 86 L236 160 L204 156 Z" fill="#1d232b" stroke="#0c1015" strokeWidth="2" />
            {/* Grip */}
            <path d="M294 86 L320 86 L342 152 L310 156 Z" fill="#232b35" stroke="#0c1015" strokeWidth="2" />
            {/* Vertical foregrip */}
            <rect x="148" y="82" width="18" height="44" rx="3" fill="#1f262f" stroke="#0c1015" strokeWidth="2" />
            {/* Stock */}
            <path d="M324 56 L414 60 L414 106 L380 96 L326 84 Z" fill="url(#m4tan)" stroke="#171c22" strokeWidth="2" />
            {/* Trigger guard */}
            <path d="M276 88 L296 88 L294 104 L274 104 Z" fill="none" stroke="#181f27" strokeWidth="4" />
          </svg>
        )}

        {weaponId === 'akm' && (
          <svg viewBox="0 0 420 210" className="w-full h-auto drop-shadow-[0_18px_24px_rgba(0,0,0,0.65)]">
            <defs>
              <linearGradient id="akWood" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9c5b2c" />
                <stop offset="100%" stopColor="#5e3315" />
              </linearGradient>
              <linearGradient id="akSteel" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#434b56" />
                <stop offset="100%" stopColor="#181d23" />
              </linearGradient>
            </defs>
            {/* Barrel & slanted muzzle */}
            <rect x="16" y="64" width="118" height="10" rx="2" fill="#1a2026" />
            <polygon points="8,58 26,61 24,76 8,74" fill="#12161b" />
            {/* Front sight */}
            <path d="M38 64 L44 42 L52 42 L54 64 Z" fill="#181e24" />
            {/* Gas tube & wood handguard */}
            <rect x="98" y="54" width="102" height="13" rx="2" fill="url(#akWood)" />
            <rect x="98" y="68" width="108" height="20" rx="4" fill="url(#akWood)" stroke="#2b1708" strokeWidth="2" />
            {/* Receiver */}
            <path d="M204 52 L322 52 L328 90 L204 90 Z" fill="url(#akSteel)" stroke="#0d1115" strokeWidth="2" />
            {/* Red dot */}
            <rect x="242" y="34" width="38" height="18" rx="3" fill="#192028" stroke="#475569" strokeWidth="2" />
            <circle cx="261" cy="43" r="2" fill="#f59e0b" />
            {/* Banana magazine */}
            <path d="M214 88 L244 88 C236 124 224 152 198 176 L172 162 C194 140 206 116 214 88 Z" fill="#2c333d" stroke="#0c1015" strokeWidth="2" />
            {/* Pistol grip */}
            <path d="M294 88 L318 88 L338 150 L308 156 Z" fill="url(#akWood)" stroke="#2b1708" strokeWidth="2" />
            {/* Wood stock */}
            <path d="M324 58 L414 70 L414 114 L326 88 Z" fill="url(#akWood)" stroke="#2b1708" strokeWidth="2" />
          </svg>
        )}

        {weaponId === 'ump45' && (
          <svg viewBox="0 0 420 210" className="w-full h-auto drop-shadow-[0_18px_24px_rgba(0,0,0,0.65)]">
            <rect x="52" y="62" width="76" height="18" rx="4" fill="#181e26" stroke="#334155" strokeWidth="1.5" />
            <rect x="118" y="54" width="188" height="38" rx="5" fill="#232a33" stroke="#0c1015" strokeWidth="2" />
            <path d="M132 62h150" stroke="#475569" strokeWidth="2" strokeDasharray="10 7" />
            <rect x="200" y="34" width="46" height="20" rx="3" fill="#141920" stroke="#475569" strokeWidth="2" />
            <circle cx="223" cy="44" r="2.2" fill="#38bdf8" />
            {/* Straight SMG mag */}
            <path d="M188 92 L212 92 L202 174 L178 172 Z" fill="#161b22" stroke="#0c1015" strokeWidth="2" />
            {/* Foregrip */}
            <rect x="136" y="92" width="16" height="36" rx="3" fill="#161b22" />
            {/* Grip */}
            <path d="M276 92 L302 92 L322 152 L292 158 Z" fill="#1a2028" stroke="#0c1015" strokeWidth="2" />
            {/* Folding skeleton stock */}
            <path d="M306 58 L398 58 L398 96 L380 96 L380 70 L306 70 Z" fill="#1d242d" stroke="#0c1015" strokeWidth="2" />
            <path d="M306 84 L384 94 L382 104 L306 94 Z" fill="#1d242d" stroke="#0c1015" strokeWidth="2" />
          </svg>
        )}

        {weaponId === 'awm' && (
          <svg viewBox="0 0 420 210" className="w-full h-auto drop-shadow-[0_18px_24px_rgba(0,0,0,0.65)]">
            <defs>
              <linearGradient id="awmGreen" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#5d6b47" />
                <stop offset="100%" stopColor="#313b24" />
              </linearGradient>
            </defs>
            {/* Long heavy sniper barrel */}
            <rect x="6" y="64" width="168" height="9" rx="2" fill="#171d23" />
            <rect x="2" y="60" width="22" height="17" rx="2" fill="#0d1115" />
            {/* 8x Optical Scope */}
            <rect x="164" y="24" width="132" height="24" rx="6" fill="#1a2027" stroke="#3c4654" strokeWidth="2" />
            <rect x="152" y="20" width="20" height="32" rx="4" fill="#11161b" />
            <rect x="292" y="21" width="18" height="30" rx="4" fill="#11161b" />
            <rect x="196" y="48" width="10" height="12" fill="#10151a" />
            <rect x="256" y="48" width="10" height="12" fill="#10151a" />
            {/* Olive Chassis */}
            <path d="M120 62 L322 58 L414 68 L414 108 L354 100 L318 92 L292 146 L262 146 L272 94 L120 86 Z" fill="url(#awmGreen)" stroke="#1a2113" strokeWidth="2" />
            {/* Magazine */}
            <rect x="218" y="88" width="28" height="32" rx="2" fill="#1b2128" />
            {/* Bolt handle */}
            <path d="M270 62 L286 78" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
            <circle cx="288" cy="80" r="5" fill="#94a3b8" />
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
        {/* Dark vignette mask outside circular 8x lens */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at center, transparent 0%, transparent 31%, rgba(8,10,14,0.92) 33%, rgba(5,7,10,0.98) 100%)',
          }}
        />
        {/* Precision reticle */}
        <div className="relative h-[min(66vw,66vh)] w-[min(66vw,66vh)] rounded-full border-2 border-slate-300/60 shadow-[inset_0_0_40px_rgba(0,0,0,0.7)]">
          <div className="absolute left-0 right-0 top-1/2 h-[1.5px] -translate-y-1/2 bg-black/85" />
          <div className="absolute bottom-0 top-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-black/85" />
          <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
          {/* Mil-dot markers */}
          {[-20, -10, 10, 20].map((pct) => (
            <span
              key={`h-${pct}`}
              className="absolute top-1/2 h-2.5 w-[1.5px] -translate-y-1/2 bg-black/85"
              style={{ left: `${50 + pct}%` }}
            />
          ))}
          {[-20, -10, 10, 20].map((pct) => (
            <span
              key={`v-${pct}`}
              className="absolute left-1/2 h-[1.5px] w-2.5 -translate-x-1/2 bg-black/85"
              style={{ top: `${50 + pct}%` }}
            />
          ))}
          <span className="font-mono-num absolute bottom-5 left-1/2 -translate-x-1/2 text-[11px] font-semibold tracking-wider text-amber-300/90">
            8x
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
      <div className="h-32 w-32 rounded-full border border-white/20 bg-white/[0.03] backdrop-brightness-105 flex items-center justify-center">
        <div className="h-1.5 w-1.5 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
      </div>
    </div>
  );
}
