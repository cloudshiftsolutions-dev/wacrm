"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { parseReplyTarget } from "@/lib/settings/reply-target";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

export function InboxSettings() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations("Settings.inbox");
  const tCommon = useTranslations("Settings.common");
  const [saved, setSaved] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from("accounts")
      .select("reply_target_minutes")
      .eq("id", accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t("loadFailed"));
          return;
        }
        setSaved(data.reply_target_minutes);
        setDraft(String(data.reply_target_minutes));
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, t]);

  const parsed = parseReplyTarget(draft);
  const dirty = parsed !== null && parsed !== saved;

  async function handleSave() {
    if (!accountId || parsed === null || !dirty) return;
    setSaving(true);
    const { error } = await createClient()
      .from("accounts")
      .update({ reply_target_minutes: parsed })
      .eq("id", accountId);
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"));
      return;
    }
    setSaved(parsed);
    toast.success(t("saveSuccess"));
  }

  const disabled = !canEditSettings || profileLoading || saved === null;

  return (
    <SettingsPanel>
      <SettingsPanelHead title={t("title")} description={t("description")} />
      <div className="pt-2">
        <SettingsBlock title={t("replyTarget")} description={t("replyTargetDesc")}>
          <SettingsField
            label={t("minutesLabel")}
            htmlFor="reply-target"
            hint={
              <span id="reply-target-hint">
                {draft !== "" && parsed === null ? (
                  <span className="text-destructive">{t("invalid")}</span>
                ) : (
                  t("hint")
                )}
              </span>
            }
          >
            <Input
              id="reply-target"
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              step={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={disabled}
              aria-invalid={draft !== "" && parsed === null}
              aria-describedby="reply-target-hint"
              className={cn(settingsInputClass, "max-w-[120px] font-mono tabular-nums")}
            />
          </SettingsField>
        </SettingsBlock>
        <SettingsSaveBar note={tCommon("adminOnly")}>
          {canEditSettings && (
            <>
              <Button
                variant="ghost"
                onClick={() => setDraft(saved === null ? "" : String(saved))}
                disabled={saving || draft === (saved === null ? "" : String(saved))}
                className={settingsGhostButtonClass}
              >
                {tCommon("cancel")}
              </Button>
              <Button
                onClick={handleSave}
                disabled={saving || !dirty}
                className={cn(settingsPrimaryButtonClass, "gap-1.5")}
              >
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                    {t("saving")}
                  </>
                ) : (
                  tCommon("saveChanges")
                )}
              </Button>
            </>
          )}
        </SettingsSaveBar>
      </div>
    </SettingsPanel>
  );
}
