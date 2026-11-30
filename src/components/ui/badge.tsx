import { cn } from "@/lib/utils";

const tones = {
  neutral: "bg-canvas text-graphite",
  dark: "bg-graphite text-white",
  red: "bg-up-soft text-up",
  green: "bg-down-soft text-down",
  yellow: "bg-doubt text-yellow-800",
  blue: "bg-blue-50 text-blue-700",
  orange: "bg-orange-50 text-orange-700",
} as const;

export function Badge({ tone = "neutral", className, children }: { tone?: keyof typeof tones; className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium", tones[tone], className)}>{children}</span>;
}
