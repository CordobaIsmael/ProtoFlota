import { useState, type FormEvent } from 'react';
import { ShieldCheck, Truck, Lock, Mail, AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import { supabase } from '../lib/supabase';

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
    <div className="min-h-screen bg-[#16342c] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#fffdf9] rounded-3xl shadow-2xl overflow-hidden border border-[#e4dac7]">
        <div className="bg-[#122b24] text-[#f5efe4] p-6 text-center">
          <div className="relative inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#f5efe4]/15 border border-[#f5efe4]/25 mb-3">
            <Truck className="w-8 h-8 text-[#f5efe4]" />
            <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#cf432e] ring-2 ring-[#122b24]" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#fffdf9]">ProtoFlota</h1>
          <p className="text-[#f5efe4]/70 text-sm mt-1">
            Interprovincial &amp; Otapeya — Control de Flota
          </p>
        </div>

        <div className="p-6">
          <div className="mb-5">
            <h2 className="text-base font-extrabold text-slate-900">
              {mode === 'login' ? 'Ingreso Autorizado' : 'Recuperar Contraseña'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {mode === 'login'
                ? 'Acceso restringido por invitación para Dirección y Administración.'
                : 'Te enviaremos un enlace seguro a tu casilla corporativa.'}
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{info}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="administracion@tuempresa.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 text-sm"
                />
              </div>
            </div>

            {mode === 'login' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Contraseña
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ingresá tu contraseña"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 text-sm"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white font-semibold text-sm transition disabled:opacity-60"
            >
              {loading
                ? 'Procesando...'
                : mode === 'login'
                  ? 'Entrar al Tablero'
                  : 'Enviar enlace de recuperación'}
            </button>
          </form>

          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => {
                setMode((m) => (m === 'login' ? 'reset' : 'login'));
                setError(null);
                setInfo(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {mode === 'login' ? '¿Olvidaste tu contraseña?' : 'Volver al ingreso'}
            </button>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              El alta de nuevos usuarios se realiza únicamente por invitación de Dirección. Los choferes no tienen acceso al sistema.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
