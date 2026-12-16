"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

interface FirstMessageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Sends the text; resolve true to close the dialog. */
  onSend: (text: string) => Promise<boolean>;
}

/**
 * Starts a chat with plain text. Used instead of the template picker
 * for accounts on the WA-AKG gateway, which have no Meta templates.
 */
export function FirstMessageDialog({ open, onOpenChange, onSend }: FirstMessageDialogProps) {
  const t = useTranslations("Inbox.firstMessage");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  async function submit() {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    try {
      if (await onSend(value)) {
        setText("");
        onOpenChange(false);
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !sending && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <Textarea
          autoFocus
          rows={4}
          value={text}
          placeholder={t("placeholder")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>
            {t("cancel")}
          </Button>
          <Button onClick={() => void submit()} disabled={!text.trim() || sending}>
            {sending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t("send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
