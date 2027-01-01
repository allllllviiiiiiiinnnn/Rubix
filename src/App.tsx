import { useCallback, useEffect, useState } from 'react';
import { RubixHeader } from './components/rubix/RubixHeader';
import { AuthPage } from './pages/AuthPage';
import { AvatarPage } from './pages/AvatarPage';
import { BaseplateGame } from './pages/BaseplateGame';
import { HomePage } from './pages/HomePage';
import { ProfilePage } from './pages/ProfilePage';
import { fetchSessionUser, isStandaloneMode, logoutAccount } from './rubix/store';
import type { RubixUser } from './rubix/types';

function readRoutePath(): string {
  if (isStandaloneMode()) {
    const hash = window.location.hash.replace(/^#/, '');
    return hash.startsWith('/') ? hash : '/login';
  }
  return window.location.pathname || '/';
}

function parseProfileId(pathname: string): number | null {
  const match = pathname.match(/^\/users\/(\d+)\/profile\/?$/);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<RubixUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [pathname, setPathname] = useState<string>(() => readRoutePath());

  const navigate = useCallback((nextPath: string, replace = false) => {
    if (isStandaloneMode()) {
      const targetHash = `#${nextPath}`;
      if (window.location.hash !== targetHash) {
        if (replace) {
          window.history.replaceState({}, '', targetHash);
        } else {
          window.history.pushState({}, '', targetHash);
        }
      }
    } else if (window.location.pathname !== nextPath) {
      if (replace) {
        window.history.replaceState({}, '', nextPath);
      } else {
        window.history.pushState({}, '', nextPath);
      }
    }
    setPathname(nextPath);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const onRouteChange = () => {
      setPathname(readRoutePath());
    };
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchSessionUser().then((user) => {
      if (!active) return;
      setCurrentUser(user);
      setAuthReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!currentUser && pathname !== '/login' && pathname !== '/signup') {
      navigate('/login', true);
    } else if (
      currentUser &&
      (pathname === '/' || pathname === '/login' || pathname === '/signup')
    ) {
      navigate('/home', true);
    }
  }, [authReady, currentUser, pathname, navigate]);

  const handleAuthSuccess = useCallback(
    (user: RubixUser) => {
      setCurrentUser(user);
      navigate('/home', true);
    },
    [navigate],
  );

  const handleLogout = useCallback(async () => {
    await logoutAccount();
    setCurrentUser(null);
    navigate('/login', true);
  }, [navigate]);

  if (!authReady) {
    return (
      <div className="min-h-screen w-full bg-[#f2f4f5] flex items-center justify-center text-sm text-[#5b636a]">
        Loading Rubix...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthPage
        initialMode={pathname === '/signup' ? 'signup' : 'login'}
        onAuthSuccess={handleAuthSuccess}
      />
    );
  }

  if (pathname === '/games/baseplate') {
    return (
      <BaseplateGame
        user={currentUser}
        onExit={() => navigate('/home')}
      />
    );
  }

  const profileId = parseProfileId(pathname);

  return (
    <div className="min-h-screen w-full bg-[#f2f4f5] text-[#191b1d]">
      <RubixHeader
        currentUser={currentUser}
        activePath={pathname}
        onNavigate={navigate}
        onLogout={handleLogout}
      />

      {profileId !== null ? (
        <ProfilePage
          profileId={profileId}
          currentUser={currentUser}
          onUserUpdated={setCurrentUser}
          onNavigate={navigate}
        />
      ) : pathname === '/avatar' ? (
        <AvatarPage
          currentUser={currentUser}
          onUserUpdated={setCurrentUser}
          onNavigate={navigate}
        />
      ) : (
        <HomePage
          currentUser={currentUser}
          onUserUpdated={setCurrentUser}
          onNavigate={navigate}
        />
      )}
    </div>
  );
}
