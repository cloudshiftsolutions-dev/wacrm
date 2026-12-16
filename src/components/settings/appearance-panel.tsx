"use client";

import { Check } from "lucide-react";

import { useTheme } from "@/hooks/use-theme";
import { MODES, THEMES, type Mode } from "@/lib/themes";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { SettingsPanelHead } from "./settings-panel-head";
import { SettingsBlock, SettingsPanel } from "./settings-layout";

/**
 * Appearance panel — light/dark mode + accent-color picker.
 *
 * Two independent controls: a mode toggle (light / dark) and the
 * accent swatches. Either applies + persists immediately. No save
 * button: each change is a single attribute swap on <html>, there's
 * nothing to roll back.
 *
 * Persistence: localStorage only (device-scoped). The boot script in
 * layout.tsx replays both choices before first paint on subsequent
 * loads.
 */
export function AppearancePanel() {
  const { theme, setTheme, mode, setMode } = useTheme();
  const t = useTranslations("Settings.appearance");
  const tS = useTranslations("Settings");

  return (
    <SettingsPanel className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t("title")} description={t("description")} />

      <div className="pt-2">
        <SettingsBlock title={t("mode")} description={tS("blocks.modeDesc")}>
          <div
            role="radiogroup"
            aria-label={t("colorMode")}
            className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(2,180px)]"
          >
            {MODES.map((m) => (
              <ModeTile
                key={m}
                mode={m}
                isActive={m === mode}
                onPick={() => setMode(m)}
              />
            ))}
          </div>
        </SettingsBlock>

        <SettingsBlock title={t("accentColor")} description={tS("blocks.accentDesc")}>
          <div className="flex flex-wrap items-center gap-2.5">
            {THEMES.map((tObj) => {
              const name = t(`themes.${tObj.id}.name`);
              const isActive = tObj.id === theme;
              return (
                <button
                  key={tObj.id}
                  type="button"
                  onClick={() => setTheme(tObj.id)}
                  aria-pressed={isActive}
                  aria-label={t("useTheme", { name })}
                  title={`${name} — ${t(`themes.${tObj.id}.tagline`)}`}
                  className={cn(
                    "grid size-8 place-items-center rounded-full border-2 transition-colors",
                    isActive
                      ? "border-foreground"
                      : "border-transparent hover:border-border",
                  )}
                >
                  <span
                    aria-hidden
                    className="block size-[22px] rounded-full"
                    style={{
                      background: tObj.swatch,
                      boxShadow: "inset 0 0 0 1px oklch(0.5 0 0 / 0.15)",
                    }}
                  />
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            <span className="text-foreground">{t(`themes.${theme}.name`)}</span>
            {" · "}
            {t(`themes.${theme}.tagline`)}
          </p>
        </SettingsBlock>
      </div>
    </SettingsPanel>
  );
}

/*
 * Miniature of each mode. These colours depict light and dark
 * themselves, so they stay fixed whichever mode is active.
 */
const MODE_PREVIEW: Record<Mode, { bg: string; side: string; card: string }> = {
  light: { bg: "#f4f4f5", side: "#e4e4e7", card: "#ffffff" },
  dark: { bg: "#141415", side: "#0e0e0f", card: "#232325" },
};

function ModeTile({
  mode,
  isActive,
  onPick,
}: {
  mode: Mode;
  isActive: boolean;
  onPick: () => void;
}) {
  const t = useTranslations("Settings.appearance");
  const pv = MODE_PREVIEW[mode];
  return (
    <button
      type="button"
      role="radio"
      onClick={onPick}
      aria-checked={isActive}
      aria-label={t("useMode", { mode: t(`modes.${mode}`) })}
      className={cn(
        "overflow-hidden rounded-[12px] border text-left transition-colors",
        isActive
          ? "border-primary/60 ring-[3px] ring-primary/15"
          : "border-border hover:border-foreground/20",
      )}
    >
      <span
        aria-hidden
        className="grid h-24 grid-cols-[36px_1fr]"
        style={{ background: pv.bg }}
      >
        <span className="block" style={{ background: pv.side }} />
        <span className="block p-3">
          <span
            className="mb-2 block h-2.5 w-3/5 rounded-[3px]"
            style={{ background: pv.card }}
          />
          <span
            className="block h-10 rounded-md"
            style={{ background: pv.card }}
          />
        </span>
      </span>
      <span className="flex items-center gap-2 border-t border-border px-3 py-2.5 text-sm text-foreground capitalize">
        {t(`modes.${mode}`)}
        {isActive && (
          <Check className="ml-auto size-4 text-primary" strokeWidth={1.5} />
        )}
      </span>
    </button>
  );
}
