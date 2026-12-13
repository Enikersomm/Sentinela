import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth } from './lib/firebase';
import {
  registerGuardShiftFs,
  resolveOperatorSession,
  subscribeAppState,
} from './lib/firestoreService';
import type { AppStatePayload, AuthUser } from './types';
import { LoginScreen } from './components/LoginScreen';
import type { AccessDeniedState, LoginMode } from './components/LoginScreen';
import { AdminDashboard } from './components/AdminDashboard';
import { PorteiroConsole } from './components/PorteiroConsole';
import { SplashScreen } from './components/SplashScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ErrorBoundary } from './components/ErrorBoundary';

const LOGIN_MODE_KEY = 'sentinela_login_mode';
let splashHandledThisLoad = false;

function shouldShowSplashOnBoot(): boolean {
  if (splashHandledThisLoad) {
    return false;
  }
  splashHandledThisLoad = true;
  try {
    window.sessionStorage.removeItem('sentinela_splash_last_shown_at');
    window.sessionStorage.removeItem('sentinela_splash_shown');
  } catch {
    // Ignore storage errors
  }
  return true;
}

function getInitialLoginMode(): LoginMode {
  try {
    const saved = window.sessionStorage.getItem(LOGIN_MODE_KEY);
    return saved === 'admin' ? 'admin' : 'guarita';
  } catch {
    return 'guarita';
  }
}

function AppContent() {
  const [showSplash, setShowSplash] = useState<boolean>(shouldShowSplashOnBoot);
  const [loginMode, setLoginMode] = useState<LoginMode>(getInitialLoginMode);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessDenied, setAccessDenied] = useState<AccessDeniedState | null>(null);
  const [appState, setAppState] = useState<AppStatePayload | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const verifySeqRef = useRef(0);

  const handleSplashComplete = useCallback(() => {
    splashHandledThisLoad = true;
    setShowSplash(false);
  }, []);

  const handleChangeMode = useCallback((mode: LoginMode) => {
    setLoginMode(mode);
    try {
      window.sessionStorage.setItem(LOGIN_MODE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const verifySession = useCallback(async (currentFbUser: FirebaseUser | null) => {
    const seq = ++verifySeqRef.current;
    setFatalError(null);

    if (!currentFbUser) {
      setUser(null);
      setAccessDenied(null);
      setAppState(null);
      setAuthLoading(false);
      return;
    }

    setAuthLoading(true);
    try {
      const resolution = await resolveOperatorSession(currentFbUser);
      if (verifySeqRef.current !== seq) return;
      if (resolution.status === 'authorized') {
        setUser(resolution.user);
        setAccessDenied(null);
      } else if (resolution.status === 'disabled') {
        setUser(null);
        setAccessDenied({ kind: 'disabled', email: resolution.email });
      } else if (resolution.status === 'unverified_email') {
        setUser(null);
        setAccessDenied({ kind: 'unverified_email', email: resolution.email });
      } else {
        setUser(null);
        setAccessDenied({
          kind: 'unauthorized',
          email: resolution.email,
          displayName: resolution.displayName,
        });
      }
    } catch (err) {
      if (verifySeqRef.current !== seq) return;
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      if (verifySeqRef.current === seq) {
        setAuthLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setFbUser(nextUser);
      setAuthReady(true);
      void verifySession(nextUser);
    });
    return unsubscribe;
  }, [verifySession]);

  // Enforce separation: a porteiro cannot enter Admin mode
  const roleMismatch =
    user !== null && user.role !== 'admin' && loginMode === 'admin';
  const effectiveUser = roleMismatch ? null : user;
  const effectiveDenied: AccessDeniedState | null = roleMismatch
    ? { kind: 'role_restricted', email: user.email }
    : accessDenied;

  const userId = effectiveUser?.id ?? null;
  const userRole = effectiveUser?.role ?? null;

  useEffect(() => {
    if (!authReady || !userId || !userRole || !effectiveUser) {
      setAppState(null);
      return;
    }
    const unsubscribe = subscribeAppState(
      effectiveUser,
      (nextState) => {
        setAppState(nextState);
      },
      (err) => {
        setFatalError(err);
      }
    );
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, userId, userRole]);

  if (fatalError) {
    throw fatalError;
  }

  async function handleLogout() {
    const currentUser = effectiveUser;
    const currentGuard = appState?.activeGuard ?? null;
    if (currentUser && currentGuard?.operatorId === currentUser.id) {
      await registerGuardShiftFs(currentUser, currentGuard, 'saida').catch(() => {});
    }
    setUser(null);
    setAppState(null);
    setAccessDenied(null);
    await signOut(auth).catch(() => {});
  }

  const showAdminDashboard =
    effectiveUser !== null &&
    effectiveUser.role === 'admin' &&
    loginMode === 'admin' &&
    appState !== null;

  const showPorteiroConsole =
    effectiveUser !== null &&
    loginMode === 'guarita' &&
    appState !== null;

  return (
    <>
      {showSplash && <SplashScreen onComplete={handleSplashComplete} />}
      <OfflineIndicator />
      {!showAdminDashboard && !showPorteiroConsole ? (
        <LoginScreen
          loginMode={loginMode}
          onChangeMode={handleChangeMode}
          authLoading={authLoading || !authReady}
          accessDenied={effectiveDenied}
          onRetryVerification={() => void verifySession(fbUser)}
          onSwitchToGuaritaMode={() => handleChangeMode('guarita')}
        />
      ) : showAdminDashboard && effectiveUser && appState ? (
        <AdminDashboard
          user={effectiveUser}
          state={appState}
          onFatalError={setFatalError}
          onLogout={() => void handleLogout()}
        />
      ) : effectiveUser && appState ? (
        <PorteiroConsole
          user={effectiveUser}
          state={appState}
          onFatalError={setFatalError}
          onLogout={() => void handleLogout()}
        />
      ) : null}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
