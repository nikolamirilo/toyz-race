// Multiplayer extras over the game: the session chat and the spectator bar.
//
// Chat lives only in memory: lines are kept while the room is open and dropped when the integrator calls
// clearChat() (leaving the room). Nothing is stored anywhere. In the lobby the panel and its input are always
// shown; in a race only the last lines are shown (they fade out) and T opens the input. While the input has the
// focus, every key goes to it and none reaches the game (see createUI's onKeyDown).

import { useLayoutEffect, useRef } from 'react';
import { REACTIONS } from '../reactions.js';

const cx = (...a) => a.filter(Boolean).join(' ');
const MAX_LINES = 50;
export const CHAT_MAX = 200;

/** @param {{ handlers: Record<string, Function>, bump: () => void }} opts  bump must re-render synchronously (openInput focuses right after) */
export function createChat({ handlers, bump }) {
  const h = handlers || {};
  const chat = {
    /** null (hidden) | 'lobby' | 'race' */
    placement: null,
    /** @type {{ id: number, name?: string, text: string, self?: boolean, system?: boolean, react?: string | null }[]} */
    lines: [],
    open: false,
    draft: '',
    /** @type {HTMLInputElement | null} */
    input: null,
    /** spectator bar: { name } of the watched car, or null */
    spectating: null,
    seq: 0,
    /** the reaction picker is open (race) */
    reacting: false,

    /** opts: { placement: 'lobby' | 'race' } or null to hide the chat */
    set(opts) {
      const next = opts && (opts.placement === 'lobby' || opts.placement === 'race') ? opts.placement : null;
      if (next === chat.placement) return;
      chat.close();
      chat.placement = next;
      bump();
    },
    add(line) {
      if (!line || typeof line.text !== 'string') return;
      const text = line.text.slice(0, CHAT_MAX);
      if (!text.trim()) return;
      chat.lines.push({ id: ++chat.seq, name: line.name == null ? undefined : String(line.name).slice(0, 24), text, self: !!line.self, system: !!line.system,
        react: typeof line.react === 'string' && /^#[0-9a-f]{3,8}$/i.test(line.react) ? line.react : null });
      if (chat.lines.length > MAX_LINES) chat.lines.splice(0, chat.lines.length - MAX_LINES);
      bump();
    },
    clear() {
      chat.lines = [];
      chat.draft = '';
      chat.close();
      bump();
    },
    setSpectating(info) {
      chat.spectating = info && typeof info === 'object' ? { name: String(info.name || 'Racer').slice(0, 24) } : null;
      bump();
    },

    /** true while the chat input has the keyboard */
    typing() {
      return !!chat.input && typeof document !== 'undefined' && document.activeElement === chat.input;
    },
    openInput() {
      if (!chat.placement) return;
      chat.open = true;
      bump(); // renders synchronously, so the input is on screen and can take the focus
      if (chat.input) chat.input.focus();
    },
    /** the input got / lost the focus some other way (tap, click elsewhere) */
    focused(on) {
      if (chat.open === on) return;
      chat.open = on;
      bump();
    },
    close() {
      const was = chat.open;
      chat.open = false;
      if (chat.typing()) chat.input.blur();
      if (was) bump();
    },
    submit() {
      const text = chat.draft.replace(/\s+/g, ' ').trim();
      chat.draft = '';
      if (chat.input) chat.input.value = '';
      if (text && h.onChatSend) h.onChatSend(text.slice(0, CHAT_MAX));
      // in a race the input gets out of the way again right after sending; in the lobby it stays for the next line
      if (chat.placement === 'race' || !text) chat.close();
      else bump();
    },

    /**
     * Keyboard, called before every other UI layer. `canOpen`: T may open the chat now (lobby or race on screen).
     * Returns true (handled: prevent + stop), 'pass' (typing: let the browser have it, keep it from the game) or false.
     */
    handleKey(e, canOpen) {
      if (chat.typing()) {
        if (e.key === 'Enter') {
          if (!e.repeat && !e.isComposing) chat.submit();
          return true;
        }
        if (e.key === 'Escape') {
          chat.close();
          return true;
        }
        return 'pass';
      }
      if (canOpen && chat.placement && e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        chat.openInput();
        return true;
      }
      return false;
    },
    toggleReactions(on) {
      chat.reacting = on == null ? !chat.reacting : !!on;
      bump();
    },
    react(k) {
      chat.reacting = false;
      bump();
      if (h.onReact) h.onReact(k);
    },
    /** chat / spectator click */
    spectate(dir) {
      if (h.onSpectate) h.onSpectate(dir);
    },
  };
  return chat;
}

/** @param {{ chat: ReturnType<typeof createChat>, menu: any, touch: boolean }} props */
export function MpLayer({ chat, menu, touch }) {
  const inputRef = useRef(null);
  useLayoutEffect(() => {
    chat.input = inputRef.current;
  });
  const inLobby = chat.placement === 'lobby' && menu.visible && menu.current === 'lobby';
  const inRace = chat.placement === 'race' && !menu.visible;
  const shown = inLobby || inRace;
  const open = shown && (inLobby || chat.open);
  const lines = chat.lines.slice(inLobby ? -8 : chat.open ? -10 : -5);
  const spec = chat.spectating && !menu.visible ? chat.spectating : null;
  return (
    <>
      <div className={cx('tr-chat', inLobby ? 'lobby' : 'race', open && 'open', !shown && 'off')} aria-hidden={!shown}>
        <div className="tr-chat-log" aria-live="polite">
          {lines.map((l) => (
            <div className={cx('tr-chat-l', l.self && 'self', l.system && 'sys', l.react && 'react')} key={l.id}>
              {l.system ? null : <b>{l.name || 'Player'}</b>}
              <span style={l.react ? { color: l.react } : undefined}>{l.text}</span>
            </div>
          ))}
        </div>
        <div className="tr-chat-bar">
          <input
            ref={inputRef}
            className="tr-chat-in"
            type="text"
            maxLength={CHAT_MAX}
            placeholder={touch ? 'Message' : inLobby ? 'Say something… (T)' : 'Say something… (Enter to send, Esc to close)'}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="send"
            defaultValue={chat.draft}
            onChange={(e) => { chat.draft = e.target.value; }}
            onFocus={() => chat.focused(true)}
            onBlur={() => chat.focused(false)}
            tabIndex={open ? 0 : -1}
          />
          <button type="button" className="tr-chat-send" tabIndex={-1} onPointerDown={(e) => e.preventDefault()} onClick={() => chat.submit()}>Send</button>
        </div>
        {inRace && !chat.open && !touch ? (
          <button type="button" className="tr-chat-open" title="Chat (T)" onClick={() => chat.openInput()}>
            <span aria-hidden="true">💬</span><i className="tr-key">T</i>
          </button>
        ) : null}
      </div>
      {/* phones: the chat button sits in the top-right row, next to reset / camera / pause */}
      {touch && inRace && !chat.open ? (
        <button type="button" className="tr-chat-open tr-chat-open-tc" aria-label="Chat" onClick={() => chat.openInput()}>
          <span aria-hidden="true">💬</span>
        </button>
      ) : null}
      {inRace && !chat.open && !spec ? (
        <div className={cx('tr-react', touch && 'tc', chat.reacting && 'open')}>
          <button type="button" className="tr-react-btn" aria-label="Reactions" title={touch ? 'Reactions' : 'Reactions (keys 1-6)'}
            onPointerDown={(e) => e.preventDefault()} onClick={() => chat.toggleReactions()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v10H10l-5 4v-4H4z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /><path d="M8.5 9.5h.01M12 9.5h.01M15.5 9.5h.01" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
          </button>
          {chat.reacting ? (
            <div className="tr-react-row">
              {REACTIONS.map((r, i) => (
                <button type="button" key={r.id} style={/** @type {any} */ ({ '--rc': r.color })} onPointerDown={(e) => e.preventDefault()} onClick={() => chat.react(i)}>
                  {touch ? null : <i className="tr-key">{i + 1}</i>}<span>{r.text}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {spec ? (
        <div className="tr-spec">
          <button type="button" className="tr-spec-arrow" aria-label="Previous car" onClick={() => chat.spectate(-1)}>◀</button>
          <div className="tr-spec-mid">
            <small>Spectating</small>
            <b>{spec.name}</b>
            {touch ? null : <em>← → switch car</em>}
          </div>
          <button type="button" className="tr-spec-arrow" aria-label="Next car" onClick={() => chat.spectate(1)}>▶</button>
        </div>
      ) : null}
    </>
  );
}

/**
 * Invites from friends (a room, or their party), top right, over everything but the PWA notices. Join calls
 * handlers.onInviteAccept(invite); an invite goes away after a minute (presence.js) or when dismissed.
 */
export function InviteToasts({ presence, handlers }) {
  const list = (presence.invites || []).slice(0, 3);
  if (!list.length) return null;
  return (
    <div className="tr-invites" role="status">
      {list.map((inv) => (
        <div className="tr-invite" key={inv.kind + ':' + inv.from.id + ':' + inv.at}>
          <span className="tr-invite-t">
            <b>{inv.from.name}</b>
            <small>{inv.kind === 'party' ? 'asks you to join their party' : 'invites you to their room'}</small>
          </span>
          <span className="tr-invite-b">
            <button type="button" className="tr-btn tr-small tr-go" onClick={() => { presence.dismiss(inv); if (handlers.onInviteAccept) handlers.onInviteAccept(inv); }}>Join</button>
            <button type="button" className="tr-btn tr-small" onClick={() => presence.dismiss(inv)} aria-label="Dismiss">Later</button>
          </span>
        </div>
      ))}
    </div>
  );
}
