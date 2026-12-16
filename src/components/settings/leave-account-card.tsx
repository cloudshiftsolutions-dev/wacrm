'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Loader2, LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';

/**
 * "Danger" row under the members list: destructive-tinted hairline,
 * title + description on the left, an outlined Leave button on the right.
 */
export function LeaveAccountCard({
  memberCount,
  className,
}: {
  memberCount: number;
  className?: string;
}) {
  const t = useTranslations('Settings.members');
  const router = useRouter();
  const { account, accountRole, isOwner, refreshProfile } = useAuth();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  if (!accountRole) return null;
  if (isOwner && memberCount <= 1) return null;

  const accountName = account?.name || t('thisAccount');

  async function handleLeave() {
    setLeaving(true);
    try {
      const res = await fetch('/api/account/leave', { method: 'POST' });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('leaveFailed'));
        setLeaving(false);
        return;
      }
      toast.success(t('leftToast', { account: accountName }));
      await refreshProfile();
      router.replace('/dashboard');
      router.refresh();
    } catch (err) {
      console.error('[LeaveAccountCard] leave error:', err);
      toast.error(t('networkError'));
      setLeaving(false);
    }
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-[12px] border border-destructive/30 p-4 sm:flex-row sm:items-center sm:gap-4',
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium text-foreground">{t('leaveTitle')}</h3>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {isOwner ? t('ownerCannotLeave') : t('leaveDescription')}
        </p>
      </div>
      <Button
        variant="outline"
        className="h-8 shrink-0 rounded-[8px] border-destructive/30 bg-transparent px-3 font-normal text-destructive hover:bg-destructive/10 hover:text-destructive disabled:opacity-50 dark:bg-transparent dark:hover:bg-destructive/10"
        disabled={isOwner || leaving}
        onClick={() => setConfirmOpen(true)}
      >
        <LogOut className="size-4" strokeWidth={1.5} />
        {t('leaveBtn')}
      </Button>

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!leaving) setConfirmOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('leaveDialogTitle', { account: accountName })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t('leaveDialogDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={leaving}>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleLeave} disabled={leaving}>
              {leaving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('leaving')}
                </>
              ) : (
                t('leaveBtn')
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
