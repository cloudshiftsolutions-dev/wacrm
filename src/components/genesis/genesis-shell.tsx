'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { LogOut, Store } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { GenesisProvider, useGenesis, type GenesisPermission } from '@/hooks/use-genesis';
import { GenesisError } from '@/lib/genesis/client';
import { cn } from '@/lib/utils';
import { ErrorNote, Field, Skeleton } from './parts';

const TABS: { href: string; label: string; permission?: GenesisPermission }[] = [
  { href: '/genesis', label: 'Overview' },
  { href: '/genesis/orders', label: 'Orders' },
  { href: '/genesis/chats', label: 'Paused chats', permission: 'oms:chats' },
  { href: '/genesis/catalogue', label: 'Catalogue' },
  { href: '/genesis/channels', label: 'Channels' },
  { href: '/genesis/staff', label: 'Staff', permission: 'oms:users' },
];

export function GenesisShell({ children }: { children: ReactNode }) {
  return (
    <GenesisProvider>
      <Gate>{children}</Gate>
    </GenesisProvider>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const { status, error, retry, me, can, signOut } = useGenesis();
  const pathname = usePathname();

  if (status === 'loading') {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-9 w-full max-w-xl" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (status === 'not-configured') {
    return (
      <Notice title="Genesis is not connected">
        Set <code className="rounded bg-muted px-1 py-0.5 text-foreground">GENESIS_API_URL</code> on
        this server to the address of your Genesis API, then restart it.
      </Notice>
    );
  }
  if (status === 'error') {
    return <ErrorNote message={error ?? 'Genesis could not be loaded.'} onRetry={retry} />;
  }
  if (status === 'signed-out') return <SignIn />;

  const tab = TABS.find((t) => t.href !== '/genesis' && pathname.startsWith(t.href));
  const allowed = !tab?.permission || can(tab.permission);
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border">
        <nav aria-label="Genesis" className="-mb-px flex max-w-full gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TABS.filter((t) => !t.permission || can(t.permission)).map((t) => {
            const active = t.href === '/genesis' ? pathname === t.href : pathname.startsWith(t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                // On a phone the tabs scroll; keep the current one in view.
                ref={active ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) : undefined}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors',
                  active
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2 pb-2 text-xs text-muted-foreground">
          <span>
            {me?.business?.name ? `${me.business.name} · ` : ''}
            {me?.name} ({me?.role_label})
          </span>
          {/* Signed in through the CRM account: it ends when the CRM session does. */}
          {me?.via !== 'crm' && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => void signOut().catch((e: Error) => toast.error(e.message))}
            >
              <LogOut /> Sign out of Genesis
            </Button>
          )}
        </div>
      </div>
      {allowed ? (
        children
      ) : (
        <Notice title="Your role can't open this page">
          Ask a Genesis admin to change your role if you need it.
        </Notice>
      )}
    </>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto mt-10 max-w-md text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
        <Store className="size-6" aria-hidden />
      </span>
      <h2 className="mt-3 text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

function SignIn() {
  // Set when CRM sign-in found no Genesis staff account with this CRM email.
  const { signIn, error: crmNote } = useGenesis();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [businesses, setBusinesses] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(business?: string) {
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password, business);
    } catch (err) {
      if (err instanceof GenesisError && err.status === 409 && err.businesses.length > 0) {
        setBusinesses(err.businesses);
      } else {
        setBusinesses([]);
        setError(err instanceof Error ? err.message : 'Could not sign in');
      }
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit();
  }

  if (businesses.length > 0) {
    return (
      <div className="mx-auto mt-8 w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6 shadow-card">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Choose a business</h2>
          <p className="mt-1 text-sm text-muted-foreground">Your account works in more than one.</p>
        </div>
        <div className="space-y-2">
          {businesses.map((b) => (
            <Button
              key={b.id}
              variant="outline"
              size="lg"
              className="w-full justify-start"
              disabled={busy}
              onClick={() => void submit(b.id)}
            >
              <Store /> {b.name}
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="sm" onClick={() => setBusinesses([])} disabled={busy}>
          Back
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mx-auto mt-8 w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6 shadow-card">
      <div>
        <span className="mb-4 flex size-10 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <Store className="size-5" aria-hidden />
        </span>
        <h2 className="text-lg font-semibold text-foreground">Sign in to Genesis</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Use your Genesis staff account. It is separate from your CRM login.
        </p>
        {crmNote && (
          <p className="mt-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">{crmNote}</p>
        )}
      </div>
      <Field label="Email">
        <Input
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Field label="Password">
        <Input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  );
}
