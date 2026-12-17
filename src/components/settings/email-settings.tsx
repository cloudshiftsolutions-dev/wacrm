"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { useAuth } from "@/hooks/use-auth";
import type { EmailConfigStatus } from "@/lib/email/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  SettingsBlock,
  SettingsField,
  SettingsPanel,
  SettingsSaveBar,
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from "./settings-layout";
import { SettingsPanelHead } from "./settings-panel-head";

interface FormState {
  smtp_host: string;
  smtp_port: string;
  smtp_username: string;
  smtp_password: string;
  from_email: string;
  from_name: string;
  reply_to: string;
}

const EMPTY: FormState = {
  smtp_host: "",
  smtp_port: "465",
  smtp_username: "",
  smtp_password: "",
  from_email: "",
  from_name: "",
  reply_to: "",
};

const PORTS = ["465", "587", "2525"] as const;

function toForm(status: EmailConfigStatus): FormState {
  if (!status.configured) return EMPTY;
  return {
    smtp_host: status.smtp_host ?? "",
    smtp_port: String(status.smtp_port ?? 465),
    smtp_username: status.smtp_username ?? "",
    smtp_password: "",
    from_email: status.from_email ?? "",
    from_name: status.from_name ?? "",
    reply_to: status.reply_to ?? "",
  };
}

export function EmailSettings() {
  const { canEditSettings, profileLoading } = useAuth();
  const t = useTranslations("Settings.email");
  const tCommon = useTranslations("Settings.common");

  const [status, setStatus] = useState<EmailConfigStatus | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/email/config", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error);
      setStatus(data);
      setForm(toForm(data));
    } catch {
      toast.error(t("loadFailed"));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (key: keyof FormState) => (value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const saved = status ? toForm(status) : EMPTY;
  const dirty = (Object.keys(form) as (keyof FormState)[]).some((k) => form[k] !== saved[k]);
  const configured = status?.configured === true;
  const loginChanged =
    form.smtp_host.trim().toLowerCase() !== saved.smtp_host ||
    form.smtp_username.trim() !== saved.smtp_username;
  const needsPassword = !configured || loginChanged;
  const complete =
    form.smtp_host.trim() !== "" &&
    form.smtp_username.trim() !== "" &&
    form.from_email.trim() !== "" &&
    (!needsPassword || form.smtp_password !== "");
  const disabled = !canEditSettings || profileLoading || status === null || saving || removing;

  async function handleSave() {
    if (!dirty || !complete) return;
    setSaving(true);
    try {
      const res = await fetch("/api/email/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, smtp_port: Number(form.smtp_port) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || t("saveFailed"));
        return;
      }
      toast.success(t("saveSuccess"));
      await load();
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    setRemoving(true);
    try {
      const res = await fetch("/api/email/config", { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error || t("removeFailed"));
        return;
      }
      toast.success(t("removeSuccess"));
      await load();
    } catch {
      toast.error(t("removeFailed"));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <SettingsPanel>
      <SettingsPanelHead title={t("title")} description={t("description")} />
      <div className="pt-2">
        <SettingsBlock title={t("serverTitle")} description={t("serverDesc")}>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
            <SettingsField label={t("host")} htmlFor="email-host">
              <Input
                id="email-host"
                value={form.smtp_host}
                onChange={(e) => set("smtp_host")(e.target.value)}
                placeholder="smtp.example.com"
                autoComplete="off"
                spellCheck={false}
                disabled={disabled}
                className={cn(settingsInputClass, "font-mono")}
              />
            </SettingsField>
            <SettingsField label={t("port")} htmlFor="email-port">
              <Select
                value={form.smtp_port}
                onValueChange={(value) => set("smtp_port")(String(value))}
                disabled={disabled}
              >
                <SelectTrigger id="email-port" className={cn(settingsInputClass, "w-full")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PORTS.map((port) => (
                    <SelectItem key={port} value={port}>
                      {port === "465" ? t("portImplicit", { port }) : t("portStartTls", { port })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsField>
          </div>
          <SettingsField label={t("username")} htmlFor="email-username">
            <Input
              id="email-username"
              value={form.smtp_username}
              onChange={(e) => set("smtp_username")(e.target.value)}
              placeholder="you@example.com"
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
              className={settingsInputClass}
            />
          </SettingsField>
          <SettingsField
            label={t("password")}
            htmlFor="email-password"
            hint={
              configured && !loginChanged ? t("passwordKeepHint") : t("passwordHint")
            }
          >
            <Input
              id="email-password"
              type="password"
              value={form.smtp_password}
              onChange={(e) => set("smtp_password")(e.target.value)}
              placeholder={configured && !loginChanged ? "••••••••••••" : ""}
              autoComplete="new-password"
              disabled={disabled}
              className={settingsInputClass}
            />
          </SettingsField>
        </SettingsBlock>

        <SettingsBlock title={t("senderTitle")} description={t("senderDesc")}>
          <SettingsField label={t("fromEmail")} htmlFor="email-from">
            <Input
              id="email-from"
              type="email"
              value={form.from_email}
              onChange={(e) => set("from_email")(e.target.value)}
              placeholder="sales@example.com"
              autoComplete="off"
              disabled={disabled}
              className={settingsInputClass}
            />
          </SettingsField>
          <SettingsField
            label={t("fromName")}
            optionalLabel={tCommon("optional")}
            htmlFor="email-from-name"
          >
            <Input
              id="email-from-name"
              value={form.from_name}
              onChange={(e) => set("from_name")(e.target.value)}
              maxLength={120}
              autoComplete="off"
              disabled={disabled}
              className={settingsInputClass}
            />
          </SettingsField>
          <SettingsField
            label={t("replyTo")}
            optionalLabel={tCommon("optional")}
            htmlFor="email-reply-to"
            hint={t("replyToHint")}
          >
            <Input
              id="email-reply-to"
              type="email"
              value={form.reply_to}
              onChange={(e) => set("reply_to")(e.target.value)}
              autoComplete="off"
              disabled={disabled}
              className={settingsInputClass}
            />
          </SettingsField>
        </SettingsBlock>

        <SettingsSaveBar note={canEditSettings ? t("verifyNote") : tCommon("adminOnly")}>
          {canEditSettings && (
            <>
              {configured && (
                <Button
                  variant="ghost"
                  onClick={handleRemove}
                  disabled={disabled}
                  className={cn(settingsGhostButtonClass, "text-destructive hover:text-destructive")}
                >
                  {removing ? (
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                  ) : (
                    t("remove")
                  )}
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => setForm(saved)}
                disabled={disabled || !dirty}
                className={settingsGhostButtonClass}
              >
                {tCommon("cancel")}
              </Button>
              <Button
                onClick={handleSave}
                disabled={disabled || !dirty || !complete}
                className={cn(settingsPrimaryButtonClass, "gap-1.5")}
              >
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                    {t("verifying")}
                  </>
                ) : configured ? (
                  tCommon("saveChanges")
                ) : (
                  t("connect")
                )}
              </Button>
            </>
          )}
        </SettingsSaveBar>
      </div>
    </SettingsPanel>
  );
}
