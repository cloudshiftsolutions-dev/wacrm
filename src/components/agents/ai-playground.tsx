'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { ArrowRight, Bot, Hand, MessageSquare, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from '@/components/settings/settings-layout';
import { cn } from '@/lib/utils';

import type { AgentStatus } from './use-agent-status';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  /** assistant-only: the agent signalled a human handoff on this turn. */
  handoff?: boolean;
}

function BotAvatar() {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
      <Bot className="size-4" strokeWidth={1.5} />
    </span>
  );
}

function Rows({ rows }: { rows: [string, React.ReactNode, boolean?][] }) {
  return (
    <div className="mb-5 divide-y divide-border rounded-[12px] border border-border">
      {rows.map(([label, value, mono]) => (
        <div key={label} className="flex justify-between gap-3 px-3.5 py-2.5 text-[13px]">
          <span className="text-muted-foreground">{label}</span>
          <span className={cn('min-w-0 truncate text-right text-foreground', mono && 'font-mono tabular-nums')}>
            {value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function AiPlayground({
  status,
  loaded,
  onGoToSetup,
}: {
  status: AgentStatus;
  loaded: boolean;
  onGoToSetup?: () => void;
}) {
  const t = useTranslations('Agents.playground');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const notSetUp = loaded && !status.configured;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [turns, sending]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;

    const next: Turn[] = [...turns, { role: 'user', content: text }];
    setTurns(next);
    setInput('');
    if (inputRef.current) inputRef.current.style.height = '40px';
    setSending(true);
    try {
      const res = await fetch('/api/ai/playground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Send only role+content — the server ignores anything else.
        body: JSON.stringify({
          messages: next.map((turn) => ({ role: turn.role, content: turn.content })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === 'ai_not_configured') {
          toast.error(t('notConfigured'));
        } else {
          toast.error(data.error ?? t('noReply'));
        }
        // Roll the unsent user turn back so the transcript stays clean.
        setTurns(turns);
        setInput(text);
        return;
      }
      setTurns([
        ...next,
        {
          role: 'assistant',
          content: typeof data.reply === 'string' && data.reply.trim() ? data.reply : '',
          handoff: Boolean(data.handoff),
        },
      ]);
    } catch {
      toast.error(t('unreachable'));
      setTurns(turns);
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="grid min-h-0 w-full flex-1 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-h-0 flex-col xl:border-r xl:border-border">
        <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">{t('tryTitle')}</p>
            <p className="truncate text-[13px] text-muted-foreground">{t('trySub')}</p>
          </div>
          {!notSetUp ? (
            <Button
              variant="ghost"
              onClick={() => setTurns([])}
              disabled={turns.length === 0 || sending}
              className={settingsGhostButtonClass}
            >
              <RotateCcw className="size-4" strokeWidth={1.5} />
              {t('reset')}
            </Button>
          ) : null}
        </div>

        <div
          ref={scrollRef}
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8"
        >
          {notSetUp ? (
            <div className="m-auto max-w-[380px] text-center text-sm text-muted-foreground">
              <span className="mx-auto mb-3 grid size-11 place-items-center rounded-[12px] bg-muted">
                <Bot className="size-4" strokeWidth={1.5} />
              </span>
              <p className="mb-1 font-medium text-foreground">{t('notSetUpTitle')}</p>
              <p>{t('notSetUpDesc')}</p>
              {onGoToSetup ? (
                <Button onClick={onGoToSetup} className={cn(settingsPrimaryButtonClass, 'mt-4')}>
                  {t('goToSetupCta')}
                  <ArrowRight className="size-4" strokeWidth={1.5} />
                </Button>
              ) : null}
            </div>
          ) : turns.length === 0 && !sending ? (
            <div className="m-auto max-w-[380px] text-center text-sm text-muted-foreground">
              <span className="mx-auto mb-3 grid size-11 place-items-center rounded-[12px] bg-muted">
                <MessageSquare className="size-4" strokeWidth={1.5} />
              </span>
              <p className="mb-1 font-medium text-foreground">{t('emptyTitle')}</p>
              <p>{t('emptyDesc')}</p>
            </div>
          ) : null}

          {turns.map((turn, i) =>
            turn.role === 'user' ? (
              <div
                key={i}
                className="max-w-[92%] animate-in self-end rounded-[14px] bg-primary-soft px-3.5 py-2.5 text-sm whitespace-pre-wrap text-foreground duration-200 fade-in slide-in-from-bottom-1 sm:max-w-[min(560px,86%)]"
              >
                {turn.content}
              </div>
            ) : (
              <div key={i} className="contents">
                {turn.content ? (
                  <div className="flex max-w-[92%] animate-in gap-2.5 duration-200 fade-in slide-in-from-bottom-1 sm:max-w-[min(560px,86%)]">
                    <BotAvatar />
                    <div className="min-w-0">
                      <p className="mb-1 text-xs text-muted-foreground">{t('agentName')}</p>
                      <p className="rounded-[14px] bg-muted px-3.5 py-2.5 text-sm whitespace-pre-wrap text-foreground">
                        {turn.content}
                      </p>
                    </div>
                  </div>
                ) : null}
                {turn.handoff ? (
                  <div className="inline-flex items-center gap-2 self-center rounded-[8px] border border-status-warning/35 px-2.5 py-1.5 text-[13px] text-status-warning">
                    <Hand className="size-4" strokeWidth={1.5} />
                    {t('handoff')}
                  </div>
                ) : null}
              </div>
            ),
          )}

          {sending ? (
            <div className="flex items-center gap-2.5">
              <BotAvatar />
              <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                {[0, 150, 300].map((d) => (
                  <span
                    key={d}
                    className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60"
                    style={{ animationDelay: `${d}ms` }}
                  />
                ))}
                <span className="ml-0.5">{t('thinking')}</span>
              </span>
            </div>
          ) : null}
        </div>

        {!notSetUp ? (
          <div className="flex shrink-0 items-end gap-2 border-t border-border px-4 pt-3 pb-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 flex-1 rounded-[18px] border border-border bg-card pl-1 transition-colors focus-within:border-muted-foreground/60">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = '40px';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                }}
                onKeyDown={handleKeyDown}
                placeholder={t('placeholder')}
                aria-label={t('placeholder')}
                rows={1}
                className="h-10 max-h-[120px] min-h-10 w-full resize-none bg-transparent px-2 py-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
            <button
              type="button"
              onClick={send}
              disabled={!input.trim() || sending}
              aria-label={t('send')}
              className="grid size-10 shrink-0 place-items-center rounded-full bg-foreground text-background transition-opacity active:scale-95 disabled:opacity-35"
            >
              <ArrowRight className="size-4" strokeWidth={1.5} />
            </button>
          </div>
        ) : null}
      </div>

      <aside className="hidden overflow-y-auto p-6 xl:block">
        <h2 className="mb-2.5 text-[13px] font-medium text-muted-foreground">{t('agent')}</h2>
        {notSetUp ? (
          <p className="text-[13px] text-muted-foreground">{t('notSetUpDesc')}</p>
        ) : (
          <>
            <Rows
              rows={[
                [t('model'), status.model ?? '—', true],
                [t('autoReply'), status.autoReply ? t('on') : t('off')],
                [t('repliesPerChat'), status.maxReplies ?? '—', true],
                [t('handsOffTo'), status.handoffName ?? t('queue')],
              ]}
            />
            <h2 className="mb-2.5 text-[13px] font-medium text-muted-foreground">{t('knowledge')}</h2>
            <Rows
              rows={[
                [t('documents'), status.docCount ?? '—', true],
                [t('search'), status.hasEmbeddingsKey ? t('byMeaning') : t('byKeywords')],
              ]}
            />
            <p className="text-[13px] text-muted-foreground">
              {t('sameRules')}{' '}
              {onGoToSetup ? (
                <button
                  type="button"
                  onClick={onGoToSetup}
                  className="text-foreground underline decoration-border underline-offset-[3px] hover:decoration-foreground"
                >
                  {t('changeInSetup')}
                </button>
              ) : null}
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
