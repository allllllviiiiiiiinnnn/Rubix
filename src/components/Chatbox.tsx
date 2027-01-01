import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';

export interface ChatMessage {
  id: number;
  sender: string;
  text: string;
}

interface ChatboxProps {
  messages: ChatMessage[];
  inputRef: RefObject<HTMLInputElement | null>;
  onSendMessage: (text: string) => void;
}

/**
 * Classic 2016 Roblox top-left chatbox (dark translucent window, "[Player1]:" prefix,
 * press "/" or click bar to type, Enter to send, Escape to cancel).
 */
export function Chatbox({ messages, inputRef, onSendMessage }: ChatboxProps) {
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (trimmed.length > 0) {
      onSendMessage(trimmed);
    }
    setDraft('');
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      inputRef.current?.blur();
    }
  };

  return (
    <section
      aria-label="Chat"
      className="fixed top-2 left-2 z-10 w-[336px] max-w-[calc(100vw-200px)] flex flex-col select-none pointer-events-auto font-sans"
    >
      <div
        ref={logRef}
        className={`max-h-[144px] min-h-[112px] overflow-y-auto px-2.5 py-2 space-y-1 text-[14px] leading-[1.3] text-white transition-colors duration-150 ${
          focused || messages.length > 0 ? 'bg-black/50' : 'bg-black/35'
        }`}
      >
        {messages.map((msg) => (
          <p
            key={msg.id}
            className="break-words [text-shadow:0_1px_1px_rgba(0,0,0,0.85)]"
          >
            <span className="font-bold text-[#52a8ff] mr-1">
              [{msg.sender}]:
            </span>
            <span>{msg.text}</span>
          </p>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="w-full">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
          aria-label="Chat message"
          placeholder={focused ? '' : 'To chat click here or press "/" key'}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={handleKeyDown}
          className={`w-full px-2.5 py-1.5 text-[14px] leading-snug outline-none transition-colors duration-150 ${
            focused
              ? 'bg-white/90 text-[#191919] placeholder:text-black/50'
              : 'bg-black/55 text-white placeholder:text-white/65 hover:bg-black/65'
          }`}
        />
      </form>
    </section>
  );
}
