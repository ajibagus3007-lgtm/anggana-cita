'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bot, MessageSquarePlus, Send, ShieldCheck, Sparkles, User } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';

interface ConversationItem {
  id: string;
  chatId: string;
  title: string;
  status: string;
  messageCount?: number;
  updatedAt: string;
}

interface MessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  metadata?: {
    provider?: string;
    model?: string;
  };
  createdAt: string;
}

interface ContextInfo {
  memoryCount: number;
  historyMessages: number;
  provider: string | null;
  model: string | null;
}

function formatWibTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d) + ' WIB';
}

export function AssistantWorkspace() {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [contextInfo, setContextInfo] = useState<ContextInfo | null>(null);

  const loadConversations = useCallback(async (selectId?: string | null) => {
    const res = await fetch('/api/conversations', { cache: 'no-store' });
    if (!res.ok) throw new Error('Gagal memuat daftar percakapan.');
    const json = await res.json();
    const list: ConversationItem[] = json.data || [];
    setConversations(list);
    if (selectId) {
      setActiveConvId(selectId);
    } else if (list.length > 0) {
      setActiveConvId((prev) => prev || list[0].id);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => loadConversations())
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat percakapan.');
      })
      .finally(() => {
        if (active) setLoadingConvs(false);
      });
    return () => {
      active = false;
    };
  }, [loadConversations]);

  useEffect(() => {
    if (!activeConvId) return;
    let active = true;
    fetch(`/api/conversations/${activeConvId}/messages`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json) return;
        setMessages(json.data || []);
      })
      .catch(() => {
        if (active) setMessages([]);
      })
      .finally(() => {
        if (active) setLoadingMsgs(false);
      });
    return () => {
      active = false;
    };
  }, [activeConvId]);

  async function handleSelectConversation(id: string) {
    setLoadingMsgs(true);
    setSendError(null);
    setActiveConvId(id);
  }

  async function handleNewConversation() {
    setSendError(null);
    const title = `Sesi ${new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date())}`;
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    if (res.ok) {
      const created: ConversationItem = await res.json();
      setMessages([]);
      setContextInfo(null);
      await loadConversations(created.id);
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    setSending(true);
    setSendError(null);
    try {
      let targetConvId = activeConvId;
      if (!targetConvId) {
        const createRes = await fetch('/api/conversations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: text.slice(0, 48) }),
        });
        if (createRes.ok) {
          const created: ConversationItem = await createRes.json();
          targetConvId = created.id;
          setActiveConvId(created.id);
        }
      }

      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, conversationId: targetConvId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Gagal mengirim pesan.');

      setInput('');
      if (json.contextSummary || json.provider) {
        setContextInfo({
          memoryCount: json.contextSummary?.memoryCount ?? 0,
          historyMessages: json.contextSummary?.historyMessages ?? 0,
          provider: json.provider ?? null,
          model: json.model ?? null,
        });
      }

      const finalConvId = json.conversationId || targetConvId;
      if (finalConvId) {
        const msgRes = await fetch(`/api/conversations/${finalConvId}/messages`, { cache: 'no-store' });
        if (msgRes.ok) {
          const msgJson = await msgRes.json();
          setMessages(msgJson.data || []);
        }
        await loadConversations(finalConvId);
      }
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSending(false);
    }
  }

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-bold text-[var(--color-text-primary)]">
              Personal Assistant (@aji)
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Percakapan persisten terhubung ke Hybrid AI Router &amp; Structured Memory non-sensitif.
            </p>
          </div>
          <Button variant="primary" size="md" onClick={handleNewConversation} className="shrink-0">
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            <span>Percakapan Baru</span>
          </Button>
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--color-border)] flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-secondary)]">
            <ShieldCheck className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
            Private &amp; Restricted memory tidak pernah dikirim ke AI
          </span>
          {contextInfo && (
            <>
              <StatusBadge tone="info" label={`Memori konteks: ${contextInfo.memoryCount}`} />
              <StatusBadge tone="neutral" label={`Riwayat turn: ${contextInfo.historyMessages}`} />
              {contextInfo.provider && (
                <StatusBadge
                  tone="success"
                  label={`${contextInfo.provider}${contextInfo.model ? ` / ${contextInfo.model}` : ''}`}
                />
              )}
            </>
          )}
        </div>
      </Card>

      {error ? (
        <ErrorState
          description={error}
          action={<Button size="sm" variant="secondary" onClick={() => window.location.reload()}>Muat Ulang</Button>}
        />
      ) : loadingConvs ? (
        <LoadingState message="Memuat sesi percakapan..." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Conversation List */}
          <Card className="lg:col-span-4">
            <CardHeader title="Daftar Sesi" subtitle={`${conversations.length} percakapan`} />
            {conversations.length === 0 ? (
              <p className="text-sm text-[var(--color-text-secondary)]">
                Belum ada sesi percakapan. Klik &ldquo;Percakapan Baru&rdquo; atau kirim pesan pertama.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {conversations.map((conv) => {
                  const isActive = conv.id === activeConvId;
                  return (
                    <li key={conv.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectConversation(conv.id)}
                        className={`w-full min-h-11 px-3 py-2.5 rounded-[var(--radius-small)] text-left transition-colors flex items-center justify-between gap-2 ${
                          isActive
                            ? 'bg-[var(--color-brand-soft)] text-[var(--color-brand)] font-semibold'
                            : 'hover:bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)]'
                        }`}
                      >
                        <span className="text-sm truncate">{conv.title}</span>
                        {conv.messageCount !== undefined && (
                          <span className="text-xs text-[var(--color-text-secondary)] shrink-0">
                            {conv.messageCount}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* Chat Thread & Composer */}
          <Card className="lg:col-span-8 flex flex-col">
            <CardHeader
              title={activeConv ? activeConv.title : 'Ruang Percakapan'}
              subtitle={activeConv ? `ID: ${activeConv.id.slice(0, 8)}` : 'Pilih atau mulai sesi'}
              action={
                <StatusBadge
                  tone="info"
                  label="AI Router"
                />
              }
            />

            <div className="min-h-[320px] max-h-[480px] overflow-y-auto space-y-3 py-2 pr-1">
              {loadingMsgs ? (
                <LoadingState message="Memuat riwayat pesan..." />
              ) : messages.length === 0 ? (
                <EmptyState
                  icon={<Sparkles className="h-6 w-6" aria-hidden="true" />}
                  title="Belum ada pesan di sesi ini"
                  description="Tanyakan sesuatu ke Anggana atau gunakan perintah seperti @aji status, @aji tasks, atau @aji approvals."
                />
              ) : (
                messages.map((m) => {
                  const isUser = m.role === 'user';
                  return (
                    <div
                      key={m.id}
                      className={`flex gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && (
                        <div className="h-8 w-8 rounded-full bg-[var(--color-brand-soft)] text-[var(--color-brand)] flex items-center justify-center shrink-0 mt-1">
                          <Bot className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                      <div
                        className={`max-w-[85%] rounded-[var(--radius-medium)] px-4 py-3 text-sm whitespace-pre-wrap break-words ${
                          isUser
                            ? 'bg-[var(--color-brand)] text-white'
                            : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] border border-[var(--color-border)]'
                        }`}
                      >
                        <p>{m.content}</p>
                        <div
                          className={`mt-1.5 flex items-center gap-2 text-[11px] ${
                            isUser ? 'text-white/80' : 'text-[var(--color-text-secondary)]'
                          }`}
                        >
                          <span>{formatWibTime(m.createdAt)}</span>
                          {!isUser && m.metadata?.provider && (
                            <span>• {m.metadata.provider}{m.metadata.model ? ` (${m.metadata.model})` : ''}</span>
                          )}
                        </div>
                      </div>
                      {isUser && (
                        <div className="h-8 w-8 rounded-full bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[var(--color-text-secondary)] flex items-center justify-center shrink-0 mt-1">
                          <User className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {sendError && (
              <p role="alert" className="mt-2 text-xs font-medium text-[var(--color-danger)]">
                {sendError}
              </p>
            )}

            <form onSubmit={handleSend} className="mt-4 pt-4 border-t border-[var(--color-border)] flex flex-col sm:flex-row gap-2.5">
              <label htmlFor="assistant-composer" className="sr-only">
                Tulis pesan untuk Anggana
              </label>
              <input
                id="assistant-composer"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Tulis pesan atau perintah @aji..."
                disabled={sending}
                className="flex-1 min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)]"
              />
              <Button type="submit" variant="primary" size="md" disabled={sending || !input.trim()} className="shrink-0">
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>{sending ? 'Mengirim...' : 'Kirim'}</span>
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
