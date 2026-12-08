import { useState, type FormEvent } from 'react';
import { ShieldCheck, Lock, Mail, KeyRound, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AlertBanner, Button, Field } from './ui';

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
      {/* Left Architectural Brand Column */}
      <div className="lg:col-span-7 bg-[#111416] pf-tech-grid text-[#eef1f3] flex flex-col justify-between p-6 sm:p-10 lg:p-14 border-b lg:border-b-0 lg:border-r border-[#242a30]">
        <div className="flex items-center justify-between gap-4 border-b border-[#252b30] pb-5">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-[4px] bg-[#eef1f3] text-[#111416] flex items-center justify-center font-mono-tech font-bold text-xs tracking-tighter">
              PF
            </div>
            <div>
              <span className="font-bold text-sm tracking-tight text-white block leading-none">
                ProtoFlota
              </span>
              <span className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[#8a949e] block mt-1">
                Sistema de Control de Flota
              </span>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-2 font-mono-tech text-[10px] uppercase tracking-[0.12em] text-[#8a949e] px-2.5 py-1 border border-[#252b30] rounded-[3px] bg-[#161a1e]">
            <span className="w-1.5 h-1.5 rounded-[1px] bg-[#2ea68a]" />
            Operación Corporativa
          </span>
        </div>

        <div className="my-10 lg:my-0 max-w-xl space-y-6">
          <p className="font-mono-tech text-[11px] uppercase tracking-[0.16em] text-[#2ea68a]">
            Despacho · Cumplimiento · Mantenimiento
          </p>
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.03em] leading-[1.08] text-white">
            Control operativo y documental para flota de carga pesada.
          </h1>
          <p className="text-sm sm:text-[15px] text-[#9aa4ae] leading-relaxed max-w-lg">
            Consola unificada para Dirección y Administración de{' '}
            <span className="text-[#eef1f3] font-medium">Expreso Interprovincial S.R.L.</span> y{' '}
            <span className="text-[#eef1f3] font-medium">Otapeya Logística S.A.</span>
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-0 border-t border-b border-[#252b30] divide-y sm:divide-y-0 sm:divide-x divide-[#252b30] pt-0">
            <div className="py-4 sm:pr-4">
              <span className="font-mono-tech text-[10px] text-[#6d7781] block">01</span>
              <p className="text-xs font-semibold text-[#eef1f3] mt-1">Habilitación de Conjuntos</p>
              <p className="text-[11px] text-[#8a949e] mt-0.5 leading-snug">
                Cruce en vivo de tractor, semi y chofer.
              </p>
            </div>
            <div className="py-4 sm:px-4">
              <span className="font-mono-tech text-[10px] text-[#6d7781] block">02</span>
              <p className="text-xs font-semibold text-[#eef1f3] mt-1">Carpeta Digital PDF</p>
              <p className="text-[11px] text-[#8a949e] mt-0.5 leading-snug">
                Legajos unificados con vencimientos y SENASA.
              </p>
            </div>
            <div className="py-4 sm:pl-4">
              <span className="font-mono-tech text-[10px] text-[#6d7781] block">03</span>
              <p className="text-xs font-semibold text-[#eef1f3] mt-1">Órdenes y Gasoil</p>
              <p className="text-[11px] text-[#8a949e] mt-0.5 leading-snug">
                Emisión oficial, facturas QR ARCA e incidentes.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[#252b30] pt-5 text-[11px] font-mono-tech text-[#727d87]">
          <span>INTERPROVINCIAL · OTAPEYA</span>
          <span>ACCESO RESTRINGIDO</span>
        </div>
      </div>

      {/* Right Editorial Sign-In Column (Flush on architectural surface, no nested card soup) */}
      <div className="lg:col-span-5 bg-[var(--pf-surface)] flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-14">
        <div className="w-full max-w-sm mx-auto space-y-7">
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
            <ShieldCheck className="w-4 h-4 text-[var(--pf-accent)] shrink-0 mt-0.5" />
            <span>
              El alta de nuevos usuarios se realiza únicamente por invitación de Dirección. Los choferes no tienen acceso al sistema.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
