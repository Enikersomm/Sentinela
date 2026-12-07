import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { signInWithEmailOrCpf } from '../lib/firestoreService';
import { PWAInstallButton } from './PWAInstallButton';

export type LoginMode = 'guarita' | 'admin';

export type AccessDeniedState =
  | { kind: 'unauthorized'; email: string; displayName: string }
  | { kind: 'disabled'; email: string }
  | { kind: 'unverified_email'; email: string }
  | { kind: 'role_restricted'; email: string };

interface LoginScreenProps {
  loginMode: LoginMode;
  onChangeMode: (mode: LoginMode) => void;
  authLoading: boolean;
  accessDenied: AccessDeniedState | null;
  onRetryVerification: () => void;
  onSwitchToGuaritaMode: () => void;
}

export function LoginScreen({
  loginMode,
  onChangeMode,
  authLoading,
  accessDenied,
  onRetryVerification,
  onSwitchToGuaritaMode,
}: LoginScreenProps) {
  const [identifier, setIdentifier] = useState('');
  const [senha, setSenha] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCredentialsLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSigningIn(true);
    try {
      await signInWithEmailOrCpf(identifier, senha);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar suas credenciais.'
      );
    } finally {
      setSigningIn(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setError('Login cancelado. Selecione sua conta Google para continuar.');
      } else if (code === 'auth/popup-blocked') {
        setError('O navegador bloqueou a janela de login. Permita pop-ups para este site.');
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setError(
          `Domínio não autorizado no Login Google (${host}). Adicione este domínio em Firebase Console > Authentication > Settings > Authorized domains ou entre com E-mail/CPF e senha.`
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível autenticar com o Google.'
        );
      }
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSwitchAccount() {
    setError(null);
    setIdentifier('');
    setSenha('');
    await signOut(auth).catch(() => {});
  }

  return (
    <div className="relative min-h-screen w-full bg-slate-950 text-slate-900 flex items-center justify-center p-4 sm:p-6 overflow-hidden">
      <img
        src="/assets/aistudio/9a2244be-6fea-4c97-8546-372cf681fb3f_5f2aad0e.png"
        alt=""
        aria-hidden="true"
        className="fixed inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
      />
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-slate-950/40 pointer-events-none"
      />

      <div className="relative z-10 w-full max-w-md bg-white/95 backdrop-blur-md rounded-xl border border-slate-200/90 shadow-2xl p-6 sm:p-8">
        <div className="flex flex-col items-center text-center mb-5">
          <img
            src="/assets/aistudio/47494c18-77e2-4d3c-8269-76ab7163c820_82364f6d.png"
            alt="Sentinela — Controle de acessos, frota e patrimônio"
            className="w-48 h-auto object-contain mb-3"
          />
          <p className="text-sm text-slate-600">
            Selecione o ambiente e entre com seus dados cadastrados
          </p>
        </div>

        {/* Mode selector on Login Screen: Guarita vs RH / Admin */}
        <div
          role="tablist"
          aria-label="Modo de acesso"
          className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 border border-slate-200 rounded-lg mb-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={loginMode === 'guarita'}
            onClick={() => {
              setError(null);
              onChangeMode('guarita');
            }}
            className={`py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              loginMode === 'guarita'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ScanLine className="w-3.5 h-3.5 shrink-0" />
            <span>Modo Guarita</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={loginMode === 'admin'}
            onClick={() => {
              setError(null);
              onChangeMode('admin');
            }}
            className={`py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              loginMode === 'admin'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>RH / Admin</span>
          </button>
        </div>

        {accessDenied ? (
          <div className="space-y-4">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-sm text-amber-900 space-y-1">
                <p className="font-semibold">
                  {accessDenied.kind === 'role_restricted'
                    ? 'Acesso restrito ao perfil RH / Admin'
                    : accessDenied.kind === 'disabled'
                    ? 'Acesso de operador desativado'
                    : accessDenied.kind === 'unverified_email'
                    ? 'E-mail não verificado'
                    : 'Conta ainda não cadastrada pelo RH / Admin'}
                </p>
                <p className="text-xs text-amber-800 leading-relaxed">
                  {accessDenied.kind === 'role_restricted'
                    ? `A conta ${accessDenied.email} possui perfil Porteiro / Vigia e não tem permissão para acessar a área administrativa.`
                    : accessDenied.kind === 'disabled'
                    ? `A conta ${accessDenied.email} está temporariamente desativada. Contate o RH ou a Administração.`
                    : accessDenied.kind === 'unverified_email'
                    ? 'Sua conta Google precisa estar com o e-mail verificado para acesso automático.'
                    : `A conta ${accessDenied.email} ainda não foi cadastrada na aba Logins (Porteiros/RH) pelo administrador.`}
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              {accessDenied.kind === 'role_restricted' ? (
                <button
                  type="button"
                  onClick={onSwitchToGuaritaMode}
                  className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ScanLine className="w-4 h-4" />
                  <span>Entrar no Modo Guarita</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRetryVerification}
                  disabled={authLoading}
                  className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-sm rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{authLoading ? 'Verificando...' : 'Verificar Novamente'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="py-2.5 px-4 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Trocar Conta</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {loginMode === 'admin' && (
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={signingIn || authLoading}
                className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shadow-sm"
              >
                <LogIn className="w-4 h-4" />
                <span>
                  {signingIn || authLoading
                    ? 'Validando acesso...'
                    : 'Entrar no RH / Admin com Google'}
                </span>
              </button>
            )}

            {loginMode === 'admin' && (
              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-xs text-slate-400">
                  ou acesse com E-mail / CPF
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
            )}

            <form onSubmit={handleCredentialsLogin} className="space-y-3.5">
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  {loginMode === 'guarita'
                    ? 'CPF (11 números) ou E-mail cadastrado'
                    : 'E-mail ou CPF cadastrado'}
                </label>
                <div className="relative">
                  <UserRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-identifier"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Ex: 22222222222 ou porteiro@empresa.com"
                    required
                    className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-senha"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  Senha
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-senha"
                    type="password"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    placeholder="Digite sua senha"
                    required
                    className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 leading-relaxed"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={signingIn || authLoading}
                className={`w-full py-2.5 px-4 disabled:opacity-60 text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                  loginMode === 'guarita'
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-slate-800 hover:bg-slate-900'
                }`}
              >
                <LogIn className="w-4 h-4" />
                <span>
                  {signingIn || authLoading
                    ? 'Validando acesso...'
                    : loginMode === 'guarita'
                    ? 'Entrar no Modo Guarita'
                    : 'Entrar no Painel RH / Admin'}
                </span>
              </button>
            </form>

            {loginMode === 'guarita' && (
              <>
                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="shrink mx-3 text-xs text-slate-400">
                    ou Conta Google autorizada
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={signingIn || authLoading}
                  className="w-full py-2.5 px-4 border border-slate-300 hover:bg-slate-50 disabled:opacity-60 text-slate-700 font-medium text-xs rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Entrar na Guarita com Conta Google</span>
                </button>
              </>
            )}

            <p className="text-xs text-center text-slate-500 leading-relaxed">
              Porteiros e vigias acessam exclusivamente o Modo Guarita com CPF, e-mail e senha cadastrados pelo RH.
            </p>
          </div>
        )}

        <div className="mt-6 pt-5 border-t border-slate-200">
          <PWAInstallButton variant="subtle" />
        </div>
      </div>
    </div>
  );
}
