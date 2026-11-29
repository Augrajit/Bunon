import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Factory,
  ShieldCheck,
  AlertCircle,
  MousePointerClick,
} from 'lucide-react';
import { ASSETS } from '../data/demoData';
import type { UserRole } from '../types/bunon';
import { WovenThreadArt } from './VectorArt';

interface LoginPageProps {
  onLogin: (role: UserRole, identifier?: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [revealed, setRevealed] = useState(false);
  const [hasInputFocus, setHasInputFocus] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);

  const [loginTab, setLoginTab] = useState<UserRole>('exporter');
  const [exporterEmail, setExporterEmail] = useState('demo@example.com');
  const [exporterPassword, setExporterPassword] = useState('••••••••••••');
  const [factoryPhone, setFactoryPhone] = useState('(removed)');
  const [factoryLicence, setFactoryLicence] = useState('TRAD/DNCC/048219');
  const [formError, setFormError] = useState<string | null>(null);
  const [portraitFailed, setPortraitFailed] = useState(false);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
    };
  }, []);

  const handleRevealEnter = () => {
    if (leaveTimerRef.current) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setRevealed(true);
  };

  const handleStageLeave = () => {
    if (hasInputFocus) return;
    if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = window.setTimeout(() => {
      setRevealed(false);
    }, 150);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (loginTab === 'exporter') {
      if (!exporterEmail.trim() || !exporterEmail.includes('@')) {
        setFormError('Please enter a valid work email address to sign in as an Exporter.');
        return;
      }
      if (!exporterPassword.trim()) {
        setFormError('Please enter a password (any demo password works).');
        return;
      }
      setFormError(null);
      onLogin('exporter', exporterEmail.trim());
    } else {
      if (!factoryPhone.trim() || factoryPhone.trim().length < 7) {
        setFormError('Please enter your verified factory mobile number.');
        return;
      }
      if (!factoryLicence.trim()) {
        setFormError('Please enter your trade licence or BGMEA/BKMEA association ID.');
        return;
      }
      setFormError(null);
      onLogin('factory', factoryPhone.trim());
    }
  };

  return (
    <div
      className="relative min-h-screen w-full bg-[#596B48] text-[#F5EFE4] flex items-center justify-center p-4 sm:p-6 lg:p-10 overflow-hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setHasInputFocus(false);
          setRevealed(false);
        }
      }}
    >
      {/* Bangladeshi Garment Factory Floor Backdrop */}
      <motion.img
        src={ASSETS.factoryFloorBg}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        animate={{
          scale: revealed ? 1.05 : 1,
        }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        className="pointer-events-none fixed inset-0 w-full h-full object-cover object-center will-change-transform"
      />

      {/* Opaque Olive Cover Matching Current Background Palette */}
      <motion.div
        aria-hidden="true"
        animate={{ opacity: revealed ? 0.86 : 0.78 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="pointer-events-none fixed inset-0 bg-[#596B48]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.12] bg-cover bg-center"
        style={{ backgroundImage: `url(${ASSETS.watercolorBg})` }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-br from-[#2F3A25]/45 via-transparent to-[#B76E50]/25"
      />

      {/* Interactive Hover Stage: Centerpiece Bunon Logo <-> Full Split Login Card */}
      <div
        data-testid="login-hover-stage"
        data-revealed={revealed ? 'true' : 'false'}
        onMouseLeave={handleStageLeave}
        className="relative z-10 w-full max-w-5xl min-h-[580px] flex items-center justify-center"
      >
        <AnimatePresence mode="wait">
          {!revealed ? (
            /* CENTERPIECE STATE: Bunon Logo Intro Portal */
            <motion.section
              key="bunon-centerpiece"
              initial={{ opacity: 0, scale: 0.92, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: -22 }}
              transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
              onMouseEnter={handleRevealEnter}
              onClick={handleRevealEnter}
              onFocus={handleRevealEnter}
              tabIndex={0}
              role="button"
              aria-label="Hover or click to open Bunon login"
              className="group relative flex flex-col items-center justify-center text-center px-8 py-12 sm:px-14 sm:py-16 rounded-[2.25rem] bg-[#3F4D32]/85 border border-[#E5D9C3]/25 shadow-2xl cursor-pointer max-w-xl w-full focus:outline-none focus:ring-2 focus:ring-[#E5D9C3]"
            >
              {/* Subtle Breathing Concentric Rings Behind Centerpiece Logo */}
              <motion.div
                aria-hidden="true"
                animate={{ scale: [1, 1.08, 1], opacity: [0.35, 0.6, 0.35] }}
                transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
                className="pointer-events-none absolute top-14 sm:top-16 h-44 w-44 rounded-full border border-[#E5D9C3]/30"
              />
              <motion.div
                aria-hidden="true"
                animate={{ scale: [1.05, 1.16, 1.05], opacity: [0.2, 0.42, 0.2] }}
                transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
                className="pointer-events-none absolute top-11 sm:top-13 h-50 w-50 rounded-full border border-[#B76E50]/40"
              />

              {/* Official Bunon Interwoven Emblem Centerpiece */}
              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 3.8, repeat: Infinity, ease: 'easeInOut' }}
                className="relative h-32 w-32 sm:h-40 sm:w-40 rounded-[2rem] bg-[#F5EFE4] p-2.5 flex items-center justify-center shadow-2xl ring-4 ring-[#E5D9C3]/25 overflow-hidden"
              >
                <img
                  src={ASSETS.logo}
                  alt="Bunon (বুনন) interwoven brand logo"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain scale-[1.18]"
                />
              </motion.div>

              <h1 className="mt-8 font-editorial text-4xl sm:text-5xl font-semibold text-[#F5EFE4] tracking-tight leading-none">
                Bunon <span className="font-bangla font-semibold text-[#E5D9C3]">বুনন</span>
              </h1>
              <p className="mt-3 text-sm sm:text-base text-[#F5EFE4]/90 max-w-md leading-relaxed">
                The AI coordinator &amp; two-sided trust layer for garment subcontracting in Bangladesh.
              </p>

              <div className="mt-7 inline-flex items-center gap-2.5 rounded-xl bg-[#B76E50] text-white px-5 py-2.5 text-xs sm:text-sm font-bold shadow-lg group-hover:bg-[#9A573C] transition-colors">
                <MousePointerClick className="w-4 h-4" aria-hidden="true" />
                <span>Hover to Enter Bunon</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </div>

              <p className="mt-5 text-[11px] text-[#E5D9C3]/75 tracking-wide">
                Gazipur · Tongi · Ashulia · Narayanganj · Direct 1-on-1 Subcontracting
              </p>
            </motion.section>
          ) : (
            /* REVEALED STATE: Split-Screen Login Card */
            <motion.main
              key="bunon-login-card"
              initial={{ opacity: 0, scale: 0.94, y: 26 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 18 }}
              transition={{ duration: 0.44, ease: [0.22, 1, 0.36, 1] }}
              onMouseEnter={handleRevealEnter}
              className="w-full rounded-3xl bg-[#3F4D32]/96 border border-[#E5D9C3]/20 shadow-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
            >
              {/* Left Column: Brand Header, Role-Aware Sign-In Form & One-Click Pitch Demo Entry */}
              <section className="lg:col-span-7 p-6 sm:p-10 lg:p-12 flex flex-col justify-between">
                <div>
                  {/* Official Attached Bunon Logo Lockup */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="h-14 w-14 rounded-2xl bg-[#F5EFE4] p-0.5 flex items-center justify-center shadow-sm shrink-0 overflow-hidden">
                        <img
                          src={ASSETS.logo}
                          alt="Bunon (বুনন) interwoven brand logo"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain scale-[1.22]"
                        />
                      </div>
                      <div>
                        <p className="font-editorial text-2xl font-semibold text-[#F5EFE4] leading-none">
                          Bunon <span className="font-bangla font-semibold text-[#F5EFE4]/90">বুনন</span>
                        </p>
                        <p className="mt-1 text-xs text-[#F5EFE4]/80">
                          The trust layer for garment subcontracting in Bangladesh
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Welcome Heading */}
                  <div className="mt-8">
                    <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#F5EFE4] tracking-tight leading-tight">
                      Welcome to <span className="text-[#F5EFE4] underline decoration-[#B76E50] decoration-2 underline-offset-4">Bunon</span>
                    </h1>
                    <p className="mt-2.5 text-sm text-[#F5EFE4]/85 leading-relaxed max-w-md">
                      Coordinate 50,000-piece subcontract runs in Bangla &amp; Banglish, prevent late shipments early, and build verified two-sided track records.
                    </p>
                  </div>

                  {/* Role-Aware Sign-In Toggle */}
                  <div
                    role="tablist"
                    aria-label="Choose account type"
                    className="mt-6 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#2F3A25] p-1.5 border border-[#6D805B]/50"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={loginTab === 'exporter'}
                      onClick={() => {
                        setLoginTab('exporter');
                        setFormError(null);
                      }}
                      className={`relative flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold transition-colors duration-150 cursor-pointer ${
                        loginTab === 'exporter'
                          ? 'text-[#F5EFE4]'
                          : 'text-[#F5EFE4]/80 hover:text-[#F5EFE4]'
                      }`}
                    >
                      {loginTab === 'exporter' && (
                        <motion.span
                          layoutId="loginRolePill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-xl bg-[#B76E50] shadow-xs"
                        />
                      )}
                      <Building2 className="relative z-10 w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="relative z-10 whitespace-nowrap">Exporter Login</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={loginTab === 'factory'}
                      onClick={() => {
                        setLoginTab('factory');
                        setFormError(null);
                      }}
                      className={`relative flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold transition-colors duration-150 cursor-pointer ${
                        loginTab === 'factory'
                          ? 'text-[#F5EFE4]'
                          : 'text-[#F5EFE4]/80 hover:text-[#F5EFE4]'
                      }`}
                    >
                      {loginTab === 'factory' && (
                        <motion.span
                          layoutId="loginRolePill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-xl bg-[#B76E50] shadow-xs"
                        />
                      )}
                      <Factory className="relative z-10 w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="relative z-10 whitespace-nowrap">Factory Login</span>
                    </button>
                  </div>

                  {/* Functional Credentials Form */}
                  <form onSubmit={handleSubmit} className="mt-5 space-y-3.5" noValidate>
                    {loginTab === 'exporter' ? (
                      <>
                        <div>
                          <label
                            htmlFor="exporter-email"
                            className="block text-xs font-medium text-[#F5EFE4]/85 mb-1.5"
                          >
                            Work Email (Exporter)
                          </label>
                          <input
                            id="exporter-email"
                            type="email"
                            value={exporterEmail}
                            onFocus={() => setHasInputFocus(true)}
                            onBlur={() => setHasInputFocus(false)}
                            onChange={(e) => setExporterEmail(e.target.value)}
                            placeholder="name@company.com"
                            className="w-full rounded-xl bg-[#E5D9C3] px-4 py-3 text-sm font-medium text-[#242D1C] placeholder:text-[#242D1C]/50 border border-transparent focus:border-[#B76E50] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="exporter-password"
                            className="block text-xs font-medium text-[#F5EFE4]/85 mb-1.5"
                          >
                            Password
                          </label>
                          <input
                            id="exporter-password"
                            type="password"
                            value={exporterPassword}
                            onFocus={() => setHasInputFocus(true)}
                            onBlur={() => setHasInputFocus(false)}
                            onChange={(e) => setExporterPassword(e.target.value)}
                            placeholder="Enter any demo password"
                            className="w-full rounded-xl bg-[#E5D9C3] px-4 py-3 text-sm font-medium text-[#242D1C] placeholder:text-[#242D1C]/50 border border-transparent focus:border-[#B76E50] focus:outline-none"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <label
                            htmlFor="factory-phone"
                            className="block text-xs font-medium text-[#F5EFE4]/85 mb-1.5"
                          >
                            Verified Mobile Number (Factory Owner / Supervisor)
                          </label>
                          <input
                            id="factory-phone"
                            type="tel"
                            value={factoryPhone}
                            onFocus={() => setHasInputFocus(true)}
                            onBlur={() => setHasInputFocus(false)}
                            onChange={(e) => setFactoryPhone(e.target.value)}
                            placeholder="+880 17XX-XXXXXX"
                            className="w-full rounded-xl bg-[#E5D9C3] px-4 py-3 text-sm font-medium text-[#242D1C] placeholder:text-[#242D1C]/50 border border-transparent focus:border-[#B76E50] focus:outline-none tabular-nums"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="factory-licence"
                            className="block text-xs font-medium text-[#F5EFE4]/85 mb-1.5"
                          >
                            Trade Licence or BGMEA / BKMEA Association ID
                          </label>
                          <input
                            id="factory-licence"
                            type="text"
                            value={factoryLicence}
                            onFocus={() => setHasInputFocus(true)}
                            onBlur={() => setHasInputFocus(false)}
                            onChange={(e) => setFactoryLicence(e.target.value)}
                            placeholder="TRAD/DNCC/048219"
                            className="w-full rounded-xl bg-[#E5D9C3] px-4 py-3 text-sm font-medium text-[#242D1C] placeholder:text-[#242D1C]/50 border border-transparent focus:border-[#B76E50] focus:outline-none font-mono"
                          />
                        </div>
                      </>
                    )}

                    {formError && (
                      <div
                        role="alert"
                        className="rounded-xl bg-[#8A4B32]/60 border border-[#F5EFE4]/25 px-3.5 py-2.5 text-xs text-[#F5EFE4] flex items-center gap-2"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-[#F5EFE4] py-3.5 px-5 text-sm font-semibold transition-colors duration-150 shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>
                        {loginTab === 'exporter' ? 'Sign In as Exporter' : 'Sign In as Verified Factory'}
                      </span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>

                  {/* One-Click Pitch Demo Buttons */}
                  <div className="mt-6 pt-5 border-t border-[#F5EFE4]/15">
                    <p className="text-xs font-semibold text-[#F5EFE4]/80 mb-3">
                      One-Click Pitch Demo Access (No Typing Needed)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => onLogin('exporter')}
                        className="rounded-xl bg-[#E5D9C3] hover:bg-[#D9CCB3] text-[#242D1C] px-4 py-3 text-xs sm:text-sm font-bold transition-colors duration-150 flex items-center justify-center gap-2 shadow-sm cursor-pointer whitespace-nowrap"
                      >
                        <Building2 className="w-4 h-4 text-[#8A4B32] shrink-0" aria-hidden="true" />
                        <span>Enter Demo as Exporter</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onLogin('factory')}
                        className="rounded-xl bg-[#2F3A25] hover:bg-[#242D1C] text-[#F5EFE4] border border-[#E5D9C3]/25 px-4 py-3 text-xs sm:text-sm font-bold transition-colors duration-150 flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <Factory className="w-4 h-4 text-[#B76E50] shrink-0" aria-hidden="true" />
                        <span>Enter Demo as Factory</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Concise Unboxed Trust Highlights */}
                <div className="mt-7 pt-4 border-t border-[#F5EFE4]/10 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#F5EFE4]/80">
                  <span className="inline-flex items-center gap-1.5 text-[#F5EFE4] font-medium whitespace-nowrap">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#B76E50]" aria-hidden="true" />
                    Verified two-sided track records
                  </span>
                  <span className="whitespace-nowrap">· Bangla/Banglish AI coordination</span>
                  <span className="whitespace-nowrap">· Free for verified factories</span>
                </div>
              </section>

              {/* Right Column: Bangladeshi Garment Coordinator Portrait */}
              <section className="lg:col-span-5 relative min-h-[340px] lg:min-h-full bg-[#475639] overflow-hidden">
                {!portraitFailed ? (
                  <img
                    src={ASSETS.loginPortrait}
                    alt="Bangladeshi garment production coordinator holding a tablet inside a modern knitwear facility"
                    referrerPolicy="no-referrer"
                    onError={() => setPortraitFailed(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-gradient-to-br from-[#475639] to-[#2F3A25] text-center">
                    <WovenThreadArt className="w-32 h-32 mb-4" />
                    <p className="font-editorial text-xl text-[#F5EFE4]">
                      Built for Bangladesh Garment Floors
                    </p>
                  </div>
                )}

                {/* Measured Contrast Scrim for Legible Editorial Overlay */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#242D1C]/92 via-[#242D1C]/20 to-transparent"
                />

                {/* Subtle Abstract Vector Art Accent & Domain Proof Caption */}
                <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-7">
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-[#F5EFE4]/80">
                        Gazipur · Tongi · Ashulia · Narayanganj
                      </p>
                      <p className="mt-1 font-editorial text-lg font-semibold text-[#F5EFE4] leading-snug">
                        One timeline from buyer PO to verified payout.
                      </p>
                      <p className="mt-1.5 text-xs text-[#F5EFE4]/80 leading-relaxed">
                        Direct 1-on-1 negotiation · Early warning rescue · Two-way accountability
                      </p>
                    </div>
                    <WovenThreadArt className="w-16 h-16 shrink-0 hidden sm:block" />
                  </div>
                </div>
              </section>
            </motion.main>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
