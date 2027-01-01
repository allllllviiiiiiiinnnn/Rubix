import { useCallback, useEffect, useRef, useState } from 'react';
import { BubbleChat, type ChatBubble } from '../components/BubbleChat';
import { Chatbox, type ChatMessage } from '../components/Chatbox';
import { Tablist, type TablistPlayer } from '../components/Tablist';
import {
  getNextFpsMode,
  loadSavedFpsMode,
  mountRobloxEngine,
  type FpsMode,
  type GameEngineHandle,
} from '../game/engine';
import { connectBaseplateMultiplayer, type MultiplayerClient } from '../game/multiplayer';
import { checkMultiplayerSupported } from '../rubix/store';
import type { RubixUser } from '../rubix/types';

interface BaseplateGameProps {
  user: RubixUser;
  onExit: () => void;
}

const MAX_MESSAGES = 50;
const MAX_BUBBLES = 3;

export function BaseplateGame({ user, onExit }: BaseplateGameProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const bubbleAnchorRef = useRef<HTMLDivElement>(null);
  const fpsRef = useRef<HTMLButtonElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const engineRef = useRef<GameEngineHandle | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const fpsModeRef = useRef<FpsMode>('vsync');
  const nextIdRef = useRef(1);
  const timersRef = useRef<number[]>([]);

  const [tablistVisible, setTablistVisible] = useState(true);
  const [shiftLockEnabled, setShiftLockEnabled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [players, setPlayers] = useState<TablistPlayer[]>([
    { id: user.id, username: user.username },
  ]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [bubbles, setBubbles] = useState<ChatBubble[]>([]);

  const pushLocalBubble = useCallback((id: number, text: string) => {
    setBubbles((prev) => {
      const next = [...prev, { id, text, fading: false }];
      return next.length > MAX_BUBBLES ? next.slice(-MAX_BUBBLES) : next;
    });

    const durationMs = Math.min(11000, Math.max(5500, 4000 + text.length * 60));
    const fadeTimer = window.setTimeout(() => {
      setBubbles((prev) =>
        prev.map((b) => (b.id === id ? { ...b, fading: true } : b)),
      );
    }, durationMs);

    const removeTimer = window.setTimeout(() => {
      setBubbles((prev) => prev.filter((b) => b.id !== id));
    }, durationMs + 320);

    timersRef.current.push(fadeTimer, removeTimer);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    fpsModeRef.current = loadSavedFpsMode();

    const handle = mountRobloxEngine(container, {
      bubbleAnchorRef,
      fpsRef,
      fpsModeRef,
      avatar: user.avatar,
      onToggleTablist: () => {
        setTablistVisible((prev) => !prev);
      },
      onShiftLockChange: (enabled) => {
        setShiftLockEnabled(enabled);
      },
      onToggleMenu: () => {
        setMenuOpen((prev) => !prev);
      },
      onFocusChat: () => {
        chatInputRef.current?.focus();
      },
      onLocalTransform: (x, y, z, facingYaw, animState) => {
        mpRef.current?.sendMove(x, y, z, facingYaw, animState);
      },
      onWebGLUnavailable: () => {
        setWebglUnavailable(true);
      },
    });
    engineRef.current = handle;

    setPlayers([{ id: user.id, username: user.username }]);

    let cancelled = false;
    checkMultiplayerSupported().then((supported) => {
      if (cancelled || !supported) return;
      const remoteIds = new Set<number>();
      const mp = connectBaseplateMultiplayer({
        onConnectedChange: (connected) => {
          if (!connected) {
            for (const rid of remoteIds) {
              handle.removeRemotePlayer(rid);
            }
            remoteIds.clear();
            setPlayers([{ id: user.id, username: user.username }]);
          }
        },
        onInit: (selfId, wirePlayers) => {
          for (const rid of remoteIds) {
            handle.removeRemotePlayer(rid);
          }
          remoteIds.clear();
          const list: TablistPlayer[] = [];
          for (const p of wirePlayers) {
            list.push({ id: p.id, username: p.username });
            if (p.id !== selfId) {
              remoteIds.add(p.id);
              handle.upsertRemotePlayer(p);
            }
          }
          setPlayers(list.length > 0 ? list : [{ id: user.id, username: user.username }]);
        },
        onPlayerJoin: (p) => {
          if (p.id === user.id) return;
          remoteIds.add(p.id);
          handle.upsertRemotePlayer(p);
          setPlayers((prev) =>
            prev.some((existing) => existing.id === p.id)
              ? prev
              : [...prev, { id: p.id, username: p.username }],
          );
        },
        onPlayerMove: (m) => {
          if (m.id === user.id) return;
          handle.updateRemotePlayer(m.id, m.x, m.y, m.z, m.facingYaw, m.animState);
        },
        onPlayerLeave: (id) => {
          remoteIds.delete(id);
          handle.removeRemotePlayer(id);
          setPlayers((prev) => prev.filter((p) => p.id !== id));
        },
        onChatMessage: (msg) => {
          const localId = nextIdRef.current++;
          setMessages((prev) => {
            const next = [...prev, { id: localId, sender: msg.sender, text: msg.text }];
            return next.length > MAX_MESSAGES ? next.slice(-MAX_MESSAGES) : next;
          });
          if (msg.userId === user.id) {
            pushLocalBubble(localId, msg.text);
          } else {
            handle.showRemoteBubble(msg.userId, msg.text);
          }
        },
      });
      mpRef.current = mp;
    });

    return () => {
      cancelled = true;
      mpRef.current?.dispose();
      mpRef.current = null;
      engineRef.current = null;
      handle.dispose();
    };
  }, [user.id, user.username, user.avatar, pushLocalBubble]);

  useEffect(() => {
    engineRef.current?.setMenuOpen(menuOpen);
  }, [menuOpen]);

  const handleResume = useCallback(() => {
    setMenuOpen(false);
  }, []);

  const handleResetAvatar = useCallback(() => {
    engineRef.current?.resetAvatar();
    setMenuOpen(false);
  }, []);

  const handleCycleFpsMode = useCallback(() => {
    const next = getNextFpsMode(fpsModeRef.current);
    fpsModeRef.current = next;
    engineRef.current?.setFpsMode(next);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.length = 0;
    };
  }, []);

  const handleSendMessage = useCallback(
    (text: string) => {
      if (mpRef.current?.sendChat(text)) {
        return;
      }
      const id = nextIdRef.current++;
      setMessages((prev) => {
        const next = [...prev, { id, sender: user.username, text }];
        return next.length > MAX_MESSAGES ? next.slice(-MAX_MESSAGES) : next;
      });
      pushLocalBubble(id, text);
    },
    [user.username, pushLocalBubble],
  );

  if (webglUnavailable) {
    return (
      <main className="w-screen h-screen flex flex-col items-center justify-center gap-4 bg-[#79b7f0] text-white p-6">
        <p className="text-base font-medium">
          WebGL is required to render the 3D baseplate.
        </p>
        <button
          type="button"
          onClick={onExit}
          className="px-4 py-2 text-sm font-semibold bg-black/55 hover:bg-black/75 cursor-pointer"
        >
          Back to Rubix
        </button>
      </main>
    );
  }

  return (
    <main className="fixed inset-0 w-screen h-screen overflow-hidden select-none bg-[#79b7f0]">
      <div ref={mountRef} className="w-full h-full" />
      {shiftLockEnabled && !menuOpen && (
        <div
          aria-hidden="true"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <circle cx="14" cy="14" r="9.5" stroke="#000000" strokeOpacity="0.65" strokeWidth="2.8" />
            <circle cx="14" cy="14" r="9.5" stroke="#ffffff" strokeWidth="1.4" />
            <circle cx="14" cy="14" r="2.2" fill="#ffffff" stroke="#000000" strokeOpacity="0.7" strokeWidth="1" />
          </svg>
        </div>
      )}
      <BubbleChat anchorRef={bubbleAnchorRef} bubbles={bubbles} />
      <Chatbox
        messages={messages}
        inputRef={chatInputRef}
        onSendMessage={handleSendMessage}
      />
      <Tablist visible={tablistVisible} playerName={user.username} players={players} />
      {menuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Game menu"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45"
        >
          <div className="w-[300px] max-w-[calc(100vw-32px)] bg-[#1f2226]/95 border border-white/15 rounded-md overflow-hidden text-white font-sans">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <span className="font-display text-base font-bold tracking-tight">
                Baseplate
              </span>
              <span className="text-[11px] font-medium text-white/55">
                ESC
              </span>
            </div>
            <div className="p-4 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleResume}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#02b757] hover:bg-[#029e4b] active:bg-[#028a41] rounded transition-colors cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={handleResetAvatar}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-white/12 hover:bg-white/20 active:bg-white/25 rounded transition-colors cursor-pointer"
              >
                Reset Avatar
              </button>
              <button
                type="button"
                onClick={onExit}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#c4281c] hover:bg-[#a92117] active:bg-[#931c13] rounded transition-colors cursor-pointer"
              >
                Leave Game
              </button>
            </div>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={onExit}
        className="fixed bottom-2 left-2 z-10 px-2.5 py-1 text-[13px] font-sans text-white bg-black/55 hover:bg-black/75 active:bg-black/85 select-none cursor-pointer leading-none transition-colors"
      >
        ← Rubix
      </button>
      <button
        ref={fpsRef}
        type="button"
        onClick={handleCycleFpsMode}
        aria-label="Frames per second. Click to change FPS cap."
        title="Click to cycle: VSync → 120 → 200 → MAX"
        className="fixed bottom-2 right-2 z-10 px-2 py-1 text-[13px] font-mono tabular-nums text-white bg-black/55 hover:bg-black/75 active:bg-black/85 select-none cursor-pointer leading-none transition-colors"
      >
        -- FPS
      </button>
    </main>
  );
}
