'use client';

import Link from 'next/link';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useGenesis, useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { genesis } from '@/lib/genesis/client';
import { ago, channelLabel } from '@/lib/genesis/format';
import type { Channel } from '@/lib/genesis/types';
import { ErrorNote, PageHeader, Skeleton, ToneBadge } from './parts';

const SYNCABLE = new Set(['website', 'tradesala']);

function ChannelState({ channel: c }: { channel: Channel }) {
  if (c.last_error) return <ToneBadge tone="critical">Sync error</ToneBadge>;
  if (c.code === 'whatsapp') {
    return (
      <ToneBadge tone={c.enabled ? 'good' : 'warning'}>{c.enabled ? 'Agent on' : 'Agent off'}</ToneBadge>
    );
  }
  return <ToneBadge tone={c.enabled ? 'good' : 'neutral'}>{c.enabled ? 'Active' : 'Paused'}</ToneBadge>;
}

export function Channels() {
  const { can } = useGenesis();
  const { data, error, reload } = useGenesisQuery<{ channels: Channel[] }>('/channels');
  const { run, pending } = useGenesisAction();

  const setAgent = (enabled: boolean) =>
    run(async () => {
      const r = await genesis<{ enabled: boolean }>('/channels/whatsapp/agent', {
        method: 'PUT',
        body: { enabled },
      });
      toast.success(
        r.enabled ? 'The WhatsApp agent is on' : 'The WhatsApp agent is off and will not reply'
      );
      reload();
    });

  const sync = (code: string) =>
    run(async () => {
      await genesis(`/channels/${code}/sync`, { method: 'POST' });
      toast.success(`${channelLabel(code)} sync started. Refresh in a minute.`);
      reload();
    });

  return (
    <>
      <PageHeader title="Channels" subtitle="Where orders come from, and whether each one is working" />
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <Skeleton className="h-40" />}
      <ul className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data?.channels.map((c) => (
          <li key={c.code} className="flex flex-col rounded-2xl bg-card p-5 text-sm shadow-card ring-1 ring-border">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">{channelLabel(c.code)}</h3>
              <ChannelState channel={c} />
            </div>
            <Link href={`/genesis/orders?channel=${c.code}`} className="mt-3 w-fit transition-colors hover:text-primary hover:underline">
              <span className="text-2xl font-semibold tabular-nums">{c.orders}</span>{' '}
              <span className="text-muted-foreground">{c.orders === 1 ? 'order' : 'orders'}</span>
            </Link>
            <p className="mt-2 text-muted-foreground">
              {c.code !== 'whatsapp'
                ? `Last sync: ${ago(c.last_sync_at)}`
                : c.enabled
                  ? 'The agent replies to customers.'
                  : 'Messages are saved, but the agent stays silent.'}
            </p>
            {c.last_error && <p className="mt-2 break-words text-destructive">{c.last_error}</p>}
            {c.code === 'whatsapp' && can('oms:chats') && (
              <label className="mt-4 flex items-center gap-2.5 font-medium">
                <Switch
                  checked={c.enabled}
                  disabled={pending}
                  onCheckedChange={(on) => void setAgent(on)}
                />
                Agent replies to customers
              </label>
            )}
            {SYNCABLE.has(c.code) && can('oms:users') && (
              <Button
                variant="outline"
                className="mt-4 w-fit"
                disabled={pending}
                onClick={() => void sync(c.code)}
              >
                Sync now
              </Button>
            )}
            {c.sync_info && (
              <details className="mt-3">
                <summary className="cursor-pointer text-muted-foreground">Connector details</summary>
                <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-muted p-3 text-xs">
                  {JSON.stringify(c.sync_info, null, 2)}
                </pre>
              </details>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
