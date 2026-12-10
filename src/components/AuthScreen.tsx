import { useState, type FormEvent } from 'react';
import { ShieldCheck, Lock, Mail, KeyRound, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AlertBanner, BrandMark, Button, Field } from './ui';

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      const cleanEmail = email.trim().toLowerCase();

      if (mode === 'login') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) {
          // Mensaje genérico para evitar enumeración de cuentas
          setError('Credenciales inválidas o acceso no habilitado.');
        }
      } else {
        await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: window.location.origin,
        });
        // Siempre responder lo mismo para no revelar si el correo existe
        setInfo(
          'Si el correo corresponde a una cuenta autorizada, recibirás un enlace para restablecer tu contraseña.'
        );
        setMode('login');
      }
    } catch {
      setError('No se pudo completar la solicitud. Intentá nuevamente en unos segundos.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[var(--pf-canvas)] text-[var(--pf-ink)]">
      {/* Left Architectural Brand Column (Below form on mobile so login is immediately above the fold) */}
      <div className="order-2 lg:order-1 lg:col-span-7 bg-[#0e151b] pf-tech-grid text-[#edf1f5] flex flex-col justify-between p-6 sm:p-10 lg:p-14 border-t lg:border-t-0 lg:border-r border-[#212e3b]">
        <div className="flex items-center justify-between gap-4 border-b border-[#212e3b] pb-5">
          <div className="flex items-center gap-3">
            <BrandMark size={34} />
            <div>
              <span className="font-semibold text-[15px] tracking-[-0.02em] text-white block leading-none">
                ProtoFlota
              </span>
              <span className="font-mono-tech text-[11px] tracking-[0.06em] text-[#b7c5d3] block mt-1">
                Sistema de Control de Flota
              </span>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-2 font-mono-tech text-[11px] font-medium text-[#b7c5d3] px-2.5 py-1 border border-[#212e3b] rounded-[3px] bg-[#141d26]">
            <span className="w-1.5 h-1.5 rounded-[1px] bg-[#e69422]" />
            Operación corporativa
          </span>
        </div>

        <div className="my-10 lg:my-0 max-w-xl space-y-6">
          <p className="inline-flex items-start gap-2 font-mono-tech text-[11px] uppercase tracking-[0.16em] text-[#e69422] leading-snug">
            <span className="w-3 h-[2px] bg-[#e69422] shrink-0 mt-[6px]" />
            <span>Despacho · Cumplimiento · Mantenimiento</span>
          </p>
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.03em] leading-[1.08] text-white">
            Control operativo y documental para flota de carga pesada.
          </h1>
          <p className="text-sm sm:text-[15px] text-[#9eb0c0] leading-relaxed max-w-lg">
            Consola unificada para Dirección y Administración de{' '}
            <span className="text-[#edf1f5] font-medium">Expreso Interprovincial S.R.L.</span> y{' '}
            <span className="text-[#edf1f5] font-medium">Otapeya Logística S.A.</span>
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-0 border-t border-b border-[#212e3b] divide-y sm:divide-y-0 sm:divide-x divide-[#212e3b] pt-0">
            <div className="py-4 sm:pr-4">
              <span className="font-mono-tech text-[11px] font-medium text-[#e69422] block">01</span>
              <p className="text-[13px] font-semibold text-[#edf1f5] mt-1">Habilitación de Conjuntos</p>
              <p className="text-xs text-[#b7c5d3] mt-0.5 leading-relaxed">
                Cruce en vivo de tractor, semi y chofer.
              </p>
            </div>
            <div className="py-4 sm:px-4">
              <span className="font-mono-tech text-[11px] font-medium text-[#e69422] block">02</span>
              <p className="text-[13px] font-semibold text-[#edf1f5] mt-1">Carpeta Digital PDF</p>
              <p className="text-xs text-[#b7c5d3] mt-0.5 leading-relaxed">
                Legajos unificados con vencimientos y SENASA.
              </p>
            </div>
            <div className="py-4 sm:pl-4">
              <span className="font-mono-tech text-[11px] font-medium text-[#e69422] block">03</span>
              <p className="text-[13px] font-semibold text-[#edf1f5] mt-1">Órdenes y Gasoil</p>
              <p className="text-xs text-[#b7c5d3] mt-0.5 leading-relaxed">
                Emisión oficial, facturas QR ARCA e incidentes.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[#212e3b] pt-5 text-[11px] font-mono-tech text-[#728495]">
          <span>INTERPROVINCIAL · OTAPEYA</span>
          <span>ACCESO RESTRINGIDO</span>
        </div>
      </div>

      {/* Right Editorial Sign-In Column (First on mobile for immediate access) */}
      <div className="order-1 lg:order-2 lg:col-span-5 bg-[var(--pf-surface)] flex flex-col justify-center px-6 py-8 sm:px-12 lg:px-14">
        <div className="w-full max-w-sm mx-auto space-y-6 sm:space-y-7">
          <div className="flex items-center gap-2.5 lg:hidden pb-2">
            <BrandMark size={30} />
            <div>
              <span className="font-semibold text-[15px] tracking-[-0.02em] text-[var(--pf-ink)] block leading-none">
                ProtoFlota
              </span>
              <span className="font-mono-tech text-[11px] tracking-[0.06em] text-[var(--pf-brand)] block mt-0.5">
                Control Operativo de Flota
              </span>
            </div>
          </div>
          <div className="space-y-2 border-b border-[var(--pf-divider)] pb-5">
            <p className="pf-eyebrow">
              {mode === 'login' ? 'Autenticación de Operador' : 'Recuperación de Credenciales'}
            </p>
            <h2 className="text-2xl font-bold tracking-[-0.025em] text-[var(--pf-ink)]">
              {mode === 'login' ? 'Ingreso Autorizado' : 'Restablecer Contraseña'}
            </h2>
            <p className="text-xs text-[var(--pf-ink-muted)] leading-relaxed">
              {mode === 'login'
                ? 'Ingresá con tu casilla corporativa habilitada por Dirección.'
                : 'Te enviaremos un enlace seguro de restablecimiento a tu correo corporativo.'}
            </p>
          </div>

          {error && <AlertBanner tone="danger">{error}</AlertBanner>}

          {info && <AlertBanner tone="ok">{info}</AlertBanner>}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Field label="Correo electrónico">
              <div className="relative">
                <Mail className="w-4 h-4 text-[var(--pf-ink-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="administracion@tuempresa.com"
                  className="pf-input h-10 pl-9 pr-3"
                />
              </div>
            </Field>

            {mode === 'login' && (
              <Field label="Contraseña">
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--pf-ink-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ingresá tu contraseña"
                    className="pf-input h-10 pl-9 pr-3"
                  />
                </div>
              </Field>
            )}

            <Button type="submit" variant="primary" size="lg" fullWidth disabled={loading}>
              <span>
                {loading
                  ? 'Verificando...'
                  : mode === 'login'
                    ? 'Ingresar a Consola'
                    : 'Enviar enlace de recuperación'}
              </span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </Button>
          </form>

          <div className="pt-1">
            <Button
              variant="tertiary"
              size="sm"
              className="-ml-2.5"
              onClick={() => {
                setMode((m) => (m === 'login' ? 'reset' : 'login'));
                setError(null);
                setInfo(null);
              }}
            >
              <KeyRound className="w-3.5 h-3.5" />
              {mode === 'login' ? '¿Olvidaste tu contraseña?' : 'Volver al ingreso'}
            </Button>
          </div>

          <div className="pt-5 border-t border-[var(--pf-divider)] flex items-start gap-2.5 text-[11px] text-[var(--pf-ink-muted)] leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[var(--pf-brand)] shrink-0 mt-0.5" />
            <span>
              El alta de nuevos usuarios se realiza únicamente por invitación de Dirección. Los choferes no tienen acceso al sistema.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
