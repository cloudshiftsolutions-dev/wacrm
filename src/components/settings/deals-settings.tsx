"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Loader2 } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { CURRENCIES } from "@/lib/currency";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import {
  SettingsBlock,
  SettingsField,
  SettingsPanel,
  SettingsSaveBar,
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from "./settings-layout";
import { SettingsPanelHead } from "./settings-panel-head";

/**
 * Deals settings — account-wide default currency.
 *
 * One currency per account (issue #218): the chosen code seeds new
 * deals and formats every aggregated total. Existing deals keep their
 * own saved currency. Writes go straight to `accounts.default_currency`;
 * the `accounts_update` RLS policy (017) already restricts that to
 * admins+, so non-admins see a disabled, read-only control.
 */
export function DealsSettings() {
  const supabase = createClient();
  const {
    accountId,
    defaultCurrency,
    canEditSettings,
    profileLoading,
    refreshProfile,
  } = useAuth();

  const [selected, setSelected] = useState(defaultCurrency);
  const [saving, setSaving] = useState(false);
  const t = useTranslations("Settings.deals");
  const tCommon = useTranslations("Settings.common");

  // Keep the select in sync once the profile (and its account default)
  // resolves, and after a save round-trips through refreshProfile.
  useEffect(() => {
    setSelected(defaultCurrency);
  }, [defaultCurrency]);

  const dirty = selected !== defaultCurrency;

  async function handleSave() {
    if (!accountId || !dirty) return;
    setSaving(true);
    const { error } = await supabase
      .from("accounts")
      .update({ default_currency: selected })
      .eq("id", accountId);
    if (error) {
      toast.error(t("saveFailed"));
      setSaving(false);
      return;
    }
    // Pull the new value back into the auth context so the deal form
    // and every total pick it up without a full reload.
    await refreshProfile();
    setSaving(false);
    toast.success(t("saveSuccess"));
  }

  return (
    <SettingsPanel>
      <SettingsPanelHead title={t("title")} description={t("description")} />
      <div className="pt-2">
        <SettingsBlock
          title={t("defaultCurrency")}
          description={t("defaultCurrencyDesc")}
        >
          <SettingsField
            label={t("currencyLabel")}
            htmlFor="default-currency"
          >
            <div className="relative max-w-[320px]">
              <select
                id="default-currency"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                disabled={!canEditSettings || profileLoading}
                className="h-9 w-full appearance-none rounded-[8px] border border-border bg-card pr-9 pl-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.symbol} {c.label} · {c.code}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.5}
              />
            </div>
          </SettingsField>
        </SettingsBlock>
        <SettingsSaveBar note={tCommon("adminOnly")}>
          {canEditSettings && (
            <>
              <Button
                variant="ghost"
                onClick={() => setSelected(defaultCurrency)}
                disabled={saving || !dirty}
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
