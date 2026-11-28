"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === "light";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isLight ? "Ativar modo escuro" : "Ativar modo claro"}
      aria-label={isLight ? "Ativar modo escuro" : "Ativar modo claro"}
      className={cn(
        "relative grid h-10 w-10 place-items-center rounded-xl border border-black/[0.07] text-slate-500 transition hover:bg-black/[0.04] hover:text-brand-600 dark:border-white/[0.07] dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white",
        className
      )}
    >
      <Sun className="h-[18px] w-[18px] dark:hidden" />
      <Moon className="hidden h-[18px] w-[18px] dark:block" />
    </button>
  );
}
