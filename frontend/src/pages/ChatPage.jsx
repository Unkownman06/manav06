import React, { useEffect, useRef, useState } from 'react';
import { Circle, MessageCircle, Search, Send, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const ChatPage = () => {
  const { apiCall, user } = useAuth();
  const [userId, setUserId] = useState('');
  const [contact, setContact] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  const loadConversation = async (targetId = userId) => {
    const trimmedId = targetId.trim();
    if (!trimmedId) return setError('Enter a User ID to open a conversation.');
    setLoading(true); setError('');
    try {
      const response = await apiCall(`/messages/${encodeURIComponent(trimmedId)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to load conversation.');
      setContact(data.contact); setMessages(data.messages);
      setUserId(trimmedId);
      const unread = data.messages.filter((message) => message.receiver_user_id === user.id && !message.read_status);
      await Promise.all(unread.map((message) => apiCall(`/messages/${message.id}/read`, { method: 'PATCH' })));
      if (unread.length) setMessages((items) => items.map((message) => message.receiver_user_id === user.id ? { ...message, read_status: 1 } : message));
    } catch (loadError) { setContact(null); setMessages([]); setError(loadError.message); }
    finally { setLoading(false); }
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    if (!contact || !messageText.trim()) return;
    setSending(true); setError('');
    try {
      const response = await apiCall('/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ receiverUserId: contact.id, messageText }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to send message.');
      setMessages((items) => [...items, data.message]); setMessageText('');
    } catch (sendError) { setError(sendError.message); }
    finally { setSending(false); }
  };
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  return <div className="mx-auto flex h-full max-w-[1400px] flex-col gap-6 p-5 sm:p-8">
    <header><p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">Secure communications</p><h1 className="text-3xl font-bold tracking-tight text-foreground">Chat</h1><p className="mt-2 text-sm text-muted-foreground">Start a private conversation with another FraudShield user by User ID.</p></header>
    <div className="grid min-h-[620px] flex-1 grid-cols-1 overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:grid-cols-[320px_1fr]">
      <aside className="border-b border-border p-5 lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-2"><span className="rounded-lg bg-primary/10 p-2 text-primary"><MessageCircle className="h-4 w-4" /></span><div><h2 className="font-bold text-foreground">New conversation</h2><p className="text-xs text-muted-foreground">Use the recipient’s User ID</p></div></div>
        <form onSubmit={(event) => { event.preventDefault(); loadConversation(); }} className="mt-5 space-y-3"><label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">User ID</label><div className="relative"><UserRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input value={userId} onChange={(event) => setUserId(event.target.value)} placeholder="Paste User ID" className="w-full rounded-xl border border-border bg-background py-2.5 pl-10 pr-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/20" /></div><button type="submit" disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Search className="h-4 w-4" />{loading ? 'Opening…' : 'Open conversation'}</button></form>
        <div className="mt-8 rounded-xl border border-border bg-muted/30 p-4 text-xs text-muted-foreground"><p className="font-semibold text-foreground">Your User ID</p><p className="mt-2 break-all font-mono text-[11px]">{user?.id}</p></div>
      </aside>
      <section className="flex min-h-[520px] flex-col">
        {error && <div className="m-4 rounded-xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}
        {contact ? <><div className="flex items-center justify-between border-b border-border px-5 py-4"><div className="flex items-center gap-3"><span className="rounded-full bg-primary/10 p-2 text-primary"><UserRound className="h-5 w-5" /></span><div><h2 className="font-bold text-foreground">{contact.name}</h2><p className="flex items-center gap-1 text-xs text-muted-foreground"><Circle className={`h-2.5 w-2.5 fill-current ${contact.is_online ? 'text-emerald-500' : 'text-slate-400'}`} />{contact.is_online ? 'Online' : 'Offline'}</p></div></div><span className="hidden font-mono text-[11px] text-muted-foreground sm:block">{contact.id}</span></div><div className="flex-1 space-y-3 overflow-y-auto bg-muted/15 p-5">{messages.length ? messages.map((message) => { const sent = message.sender_user_id === user.id; return <div key={message.id} className={`flex ${sent ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm ${sent ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md bg-background text-foreground shadow-sm ring-1 ring-border'}`}><p>{message.message_text}</p><p className={`mt-1.5 text-[10px] ${sent ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>{new Date(message.timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}{sent && ` · ${message.read_status ? 'Read' : 'Sent'}`}</p></div></div>; }) : <div className="flex h-full items-center justify-center text-sm text-muted-foreground">No messages yet. Say hello to start the conversation.</div>}<div ref={bottomRef} /></div><form onSubmit={sendMessage} className="flex gap-3 border-t border-border p-4"><input value={messageText} onChange={(event) => setMessageText(event.target.value)} maxLength="2000" placeholder="Write a message…" className="flex-1 rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/20" /><button type="submit" disabled={sending || !messageText.trim()} className="rounded-xl bg-primary px-4 py-3 text-primary-foreground disabled:opacity-50" aria-label="Send message"><Send className="h-4 w-4" /></button></form></> : <div className="flex flex-1 flex-col items-center justify-center p-10 text-center"><span className="rounded-2xl bg-primary/10 p-5 text-primary"><MessageCircle className="h-10 w-10" /></span><h2 className="mt-5 font-bold text-foreground">Select a conversation</h2><p className="mt-2 max-w-sm text-sm text-muted-foreground">Enter another user’s User ID from the panel on the left to view messages securely.</p></div>}
      </section>
    </div>
  </div>;
};

export default ChatPage;
