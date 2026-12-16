import { MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Small green channel mark pinned to an avatar corner, telling the agent
 * the conversation came in over WhatsApp. Decorative: the channel is
 * named in text wherever it matters.
 */
export function WhatsAppBadge({
  className,
  size = "sm",
}: {
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex items-center justify-center rounded-full bg-[#25d366] text-white ring-2 ring-card",
        size === "sm" ? "h-4 w-4" : "h-5 w-5",
        className,
      )}
    >
      <MessageCircle
        className={size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3"}
        strokeWidth={2.75}
        fill="currentColor"
      />
    </span>
  );
}
