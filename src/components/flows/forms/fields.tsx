"use client";

/**
 * Reusable field components shared across every per-step form.
 *
 * `NodeKeySelect` — picks a step from the flow's step list, rendered
 * with the step's icon so the dropdown reads as
 * "destination = ◇ menu" rather than an opaque slug.
 *
 * `NextNodeRow` — wraps NodeKeySelect with a label; the most common
 * per-step form row ("after this step, go to…").
 *
 * `TextRow` — wraps Input or Textarea behind a label. Pure UI sugar
 * to keep per-step forms uncluttered.
 *
 * `fieldLabelClass` / `fieldHintClass` / `fieldSelectClass` — the
 * 13px muted label, 12px hint and select-trigger looks every form in
 * the step settings panel shares.
 */

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { settingsInputClass } from "@/components/settings/settings-layout";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { NODE_META, nodeColors, type BuilderNode } from "../shared";

export const fieldLabelClass = "mb-1.5 block text-[13px] text-muted-foreground";
export const fieldHintClass = "mt-1.5 text-xs leading-[18px] text-muted-foreground";
export const fieldSelectClass = cn(settingsInputClass, "w-full min-w-0");
export const fieldTextareaClass = cn(
  settingsInputClass,
  "h-auto min-h-[88px] resize-y py-2.5",
);

export function TextRow({
  label,
  value,
  onChange,
  rows = 1,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
}) {
  return (
    <div>
      <label className={fieldLabelClass}>{label}</label>
      {rows > 1 ? (
        <Textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={rows}
          className={fieldTextareaClass}
        />
      ) : (
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={settingsInputClass}
        />
      )}
    </div>
  );
}

export function NextNodeRow({
  value,
  allNodes,
  currentKey,
  onChange,
  label,
}: {
  value: string;
  allNodes: BuilderNode[];
  currentKey: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const t = useTranslations("Flows.builder.form");
  return (
    <div>
      <label className={fieldLabelClass}>{label}</label>
      <NodeKeySelect
        value={value || null}
        nodes={allNodes}
        excludeKey={currentKey}
        onChange={(v) => onChange(v ?? "")}
        placeholder={t("pickNextNode")}
      />
    </div>
  );
}

export function NodeKeySelect({
  value,
  nodes,
  excludeKey,
  onChange,
  placeholder,
  className,
}: {
  value: string | null;
  nodes: BuilderNode[];
  excludeKey?: string;
  onChange: (v: string | null) => void;
  placeholder?: string;
  className?: string;
}) {
  const t = useTranslations("Flows.builder.form");
  const options = nodes.filter((n) => n.node_key !== excludeKey);
  return (
    <Select
      value={value ?? "__none__"}
      onValueChange={(v) => onChange(v === "__none__" ? null : v)}
    >
      <SelectTrigger className={cn(fieldSelectClass, className)}>
        <SelectValue placeholder={placeholder ?? "—"} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">{t("none")}</SelectItem>
        {options.map((n) => {
          const Icon = NODE_META[n.node_type].icon;
          return (
            <SelectItem key={n.node_key} value={n.node_key}>
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Icon
                  className="size-4 shrink-0"
                  strokeWidth={1.5}
                  style={{ color: nodeColors(n.node_type).text }}
                />
                <span className="truncate">{n.node_key}</span>
              </span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
