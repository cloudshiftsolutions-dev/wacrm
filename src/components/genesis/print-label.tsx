'use client';

import { useState, type FormEvent } from 'react';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useGenesis } from '@/hooks/use-genesis';
import { EMPTY_SENDER, loadSender, printLabel, saveSender } from '@/lib/genesis/packing-label';
import type { OrderDetail } from '@/lib/genesis/types';
import { Field } from './parts';

export function PrintLabel({ order }: { order: OrderDetail }) {
  const { me } = useGenesis();
  const [open, setOpen] = useState(false);
  const [sender, setSender] = useState(EMPTY_SENDER);
  const businessId = me?.tenant_id ?? '';

  function print(e: FormEvent) {
    e.preventDefault();
    saveSender(businessId, sender);
    try {
      printLabel(order, sender);
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not print the label');
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setSender(loadSender(businessId, me?.business?.name ?? ''));
          setOpen(true);
        }}
      >
        <Printer /> Print label
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={print} className="contents">
            <DialogHeader>
              <DialogTitle>Print packing label</DialogTitle>
              <DialogDescription>
                Set the paper size to 4×6 inches. Your sender details are remembered on this device.
              </DialogDescription>
            </DialogHeader>
            <Field label="Sender name">
              <Input
                required
                value={sender.name}
                onChange={(e) => setSender({ ...sender, name: e.target.value })}
              />
            </Field>
            <Field label="Sender address">
              <Textarea
                required
                rows={3}
                value={sender.address}
                onChange={(e) => setSender({ ...sender, address: e.target.value })}
              />
            </Field>
            <Field label="Sender phone (optional)">
              <Input
                inputMode="tel"
                value={sender.phone}
                onChange={(e) => setSender({ ...sender, phone: e.target.value })}
              />
            </Field>
            <DialogFooter>
              <Button type="submit">Print</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
