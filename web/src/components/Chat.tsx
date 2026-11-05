import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CHAT_MAX_LENGTH, type ChatMessage, type GameId } from '@esp/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { chatTime } from '../lib/format';
import { socket } from '../lib/socket';
import { t } from '../lib/strings';

export function Chat({ game, matchId }: { game: GameId; matchId: string }) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [reported, setReported] = useState<Set<number>>(new Set());
  const listRef = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  const room = `${game}/${matchId}`;

  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    api<{ messages: ChatMessage[] }>(`/api/chat/${game}/${encodeURIComponent(matchId)}`)
      .then((r) => !cancelled && setMessages(r.messages))
      .catch(() => undefined);

    const onMessage = (m: ChatMessage) => {
      if (m.room !== room) return;
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev.slice(-199), m]));
    };
    const onDeleted = ({ id }: { id: number }) => setMessages((prev) => prev.filter((m) => m.id !== id));
    socket.on('chat:message', onMessage);
    socket.on('chat:deleted', onDeleted);
    return () => {
      cancelled = true;
      socket.off('chat:message', onMessage);
      socket.off('chat:deleted', onDeleted);
    };
  }, [game, matchId, room]);

  // Keep the view pinned to the newest message unless the user scrolled up.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await socket.timeout(5000).emitWithAck('chat:send', { game, id: matchId, body: text });
      if (res.error) setError(res.error);
      else {
        setBody('');
        setError(null);
        stick.current = true;
      }
    } catch {
      setError('Not connected. Try again.');
    } finally {
      setSending(false);
    }
  };

  const remove = (id: number) => socket.emit('chat:delete', { messageId: id });
  const report = (id: number) => {
    socket.emit('chat:report', { messageId: id });
    setReported((s) => new Set(s).add(id));
  };

  return (
    <section className="chat" aria-label={t.chat}>
      <header className="chat-head">{t.chat}</header>
      <ol className="chat-list" ref={listRef} onScroll={onScroll}>
        {messages.length === 0 && <li className="chat-empty muted">{t.chatEmpty}</li>}
        {messages.map((m) => (
          <li key={m.id} className="chat-msg">
            <span className="chat-time muted">{chatTime(m.createdAt)}</span>
            <span className={`chat-user ${m.userId === user?.id ? 'me' : ''}`}>{m.username}</span>
            <span className="chat-body">{m.body}</span>
            {user && (
              <span className="chat-actions">
                {(user.role === 'mod' || m.userId === user.id) && (
                  <button className="linkbtn" onClick={() => remove(m.id)}>
                    {t.delete}
                  </button>
                )}
                {m.userId !== user.id && (
                  <button className="linkbtn" disabled={reported.has(m.id)} onClick={() => report(m.id)}>
                    {reported.has(m.id) ? t.reported : t.report}
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
      {user ? (
        <form className="chat-form" onSubmit={send}>
          <input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={CHAT_MAX_LENGTH}
            placeholder={t.chatPlaceholder}
            aria-label={t.chatPlaceholder}
          />
          <button className="btn" disabled={sending || !body.trim()}>
            {t.send}
          </button>
          {error && <p className="chat-error">{error}</p>}
          {body.length > CHAT_MAX_LENGTH - 50 && (
            <p className="chat-count muted">
              {body.length}/{CHAT_MAX_LENGTH}
            </p>
          )}
        </form>
      ) : (
        <p className="chat-guest">
          <Link to="/login">{t.login}</Link> {t.chatLoginPrompt}
        </p>
      )}
    </section>
  );
}
