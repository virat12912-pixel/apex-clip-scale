import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface ExecutiveKPICardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  subValue?: string;
  trend?: {
    value: string;
    positive: boolean;
  };
  variant?: "default" | "primary" | "success" | "warning" | "danger";
}

export function ExecutiveKPICard({
  icon: Icon,
  label,
  value,
  subValue,
  trend,
  variant = "default"
}: ExecutiveKPICardProps) {
  // Foundation restyle: flat elevated surface + line border, no gradient
  // wash and no animated glow blob. The variant only tints the icon chip
  // (and the trend pill); the card itself stays quiet so the value leads.
  const iconStyles = {
    default: "bg-muted/50 text-muted-foreground",
    primary: "bg-primary/15 text-primary",
    success: "bg-emerald-500/15 text-emerald-400",
    warning: "bg-amber-500/15 text-amber-400",
    danger: "bg-red-500/15 text-red-400"
  };

  return (
    <div className="relative overflow-hidden p-5 sm:p-6 rounded-2xl bg-elevated border border-line transition-all duration-300 hover:-translate-y-0.5 hover:border-line-highlight group">
      <div className="relative">
        <div className="flex items-start justify-between mb-4">
          <div className={cn(
            "p-3 rounded-xl transition-all duration-300 group-hover:scale-110",
            iconStyles[variant]
          )}>
            <Icon className="h-6 w-6" />
          </div>
          {trend && (
            <span className={cn(
              "text-xs font-bold px-2.5 py-1.5 rounded-full transition-all duration-300",
              trend.positive
                ? "bg-emerald-500/10 text-emerald-400"
                : "bg-red-500/10 text-red-400"
            )}>
              {trend.positive ? "↑" : "↓"} {trend.value}
            </span>
          )}
        </div>

        <div className="text-3xl font-display font-bold mb-1.5 tracking-tight tabular-nums">{value}</div>
        <div className="metric-label">{label}</div>
        {subValue && (
          <div className="text-xs text-ink-muted mt-1.5">{subValue}</div>
        )}
      </div>
    </div>
  );
}

export default ExecutiveKPICard;
