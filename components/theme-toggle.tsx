'use client'

import { Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'

export function ThemeToggle({ className }: { className: string }) {
  const { resolvedTheme, setTheme } = useTheme()

  return (
    <button type="button" onClick={() => setTheme(resolvedTheme === 'dark' || resolvedTheme === 'custom' ? 'light' : 'dark')} className={className}>
      <Moon className="size-5 dark:hidden" aria-hidden="true" />
      <Sun className="hidden size-5 dark:block" aria-hidden="true" />
      <span className="sr-only dark:hidden">Activar modo oscuro</span>
      <span className="sr-only hidden dark:block">Activar modo claro</span>
    </button>
  )
}
