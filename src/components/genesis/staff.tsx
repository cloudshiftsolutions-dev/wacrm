'use client';

import { useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useGenesis, useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { genesis } from '@/lib/genesis/client';
import { ago } from '@/lib/genesis/format';
import type { Staff as StaffMember } from '@/lib/genesis/types';
import { cn } from '@/lib/utils';
import { ErrorNote, Field, PageHeader, Skeleton, TableFrame } from './parts';

type Role = { code: string; label: string };
const EMPTY = { name: '', email: '', role: 'order_manager', password: '' };

function RoleSelect({
  roles,
  value,
  onChange,
  disabled,
  label,
}: {
  roles: Role[];
  value: string;
  onChange: (role: string) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => v && v !== value && onChange(v)} disabled={disabled}>
      <SelectTrigger className="w-full min-w-44" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {roles.map((r) => (
          <SelectItem key={r.code} value={r.code}>
            {r.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Staff() {
  const { me } = useGenesis();
  const { data, error, reload } = useGenesisQuery<{ users: StaffMember[]; roles: Role[] }>('/users');
  const { run, pending } = useGenesisAction();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);

  const update = (user: StaffMember, body: Record<string, unknown>, done: string) =>
    run(async () => {
      await genesis(`/users/${encodeURIComponent(user.id)}`, { method: 'PATCH', body });
      toast.success(done);
      reload();
    });

  function create(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await genesis('/users', { method: 'POST', body: form });
      toast.success(`${form.name} can now sign in`);
      setOpen(false);
      setForm(EMPTY);
      reload();
    });
  }

  return (
    <>
      <PageHeader
        title="Staff"
        subtitle="Who can sign in to Genesis, and what their role allows. CRM members are in Settings."
        actions={
          <Button size="lg" onClick={() => setOpen(true)} disabled={!data}>
            <UserPlus /> Add staff
          </Button>
        }
      />
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <Skeleton className="h-48" />}
      {data && (
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="text-right">Access</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.users.map((u) => {
                const self = u.id === me?.id;
                return (
                  <TableRow key={u.id} className={cn(!u.is_active && 'text-muted-foreground')}>
                    <TableCell>
                      <div className="font-medium">
                        {u.name}
                        {self && ' (you)'}
                      </div>
                      <div className="text-xs text-muted-foreground">{u.email}</div>
                    </TableCell>
                    <TableCell className="w-56">
                      {self ? (
                        u.role_label
                      ) : (
                        <RoleSelect
                          label={`Role of ${u.name}`}
                          roles={data.roles}
                          value={u.role}
                          disabled={pending}
                          onChange={(role) => void update(u, { role }, `${u.name}'s role changed`)}
                        />
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{ago(u.last_login_at)}</TableCell>
                    <TableCell className="text-right">
                      {self ? (
                        'Active'
                      ) : (
                        <Button
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            void update(
                              u,
                              { is_active: !u.is_active },
                              u.is_active ? `${u.name} can no longer sign in` : `${u.name} can sign in again`
                            )
                          }
                        >
                          {u.is_active ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableFrame>
      )}

      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add staff</DialogTitle>
            <DialogDescription>They sign in with this email and the temporary password.</DialogDescription>
          </DialogHeader>
          <form onSubmit={create} className="space-y-3">
            <Field label="Name">
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                autoComplete="off"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </Field>
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Role</span>
              <RoleSelect
                label="Role"
                roles={data?.roles ?? []}
                value={form.role}
                onChange={(role) => setForm({ ...form, role })}
              />
            </div>
            <Field
              label="Temporary password"
              hint="At least 10 characters, with letters and numbers. Share it privately."
            >
              <Input
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </Field>
            <Button type="submit" size="lg" className="w-full" disabled={pending}>
              {pending ? 'Adding…' : 'Add staff'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
