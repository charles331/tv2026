import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/components/ui/cn'
import { IconCheck } from '@renderer/components/ui/icons'

/** Un choix parmi quelques-uns, sur une ligne qui défile si elle est trop longue. */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  children
}: {
  /** Ce qu'on choisit, pour le lecteur d'écran. */
  label: string
  /** `done` : ce qui est fini là, coché à l'écran et dit au lecteur d'écran. */
  options: readonly { value: T; label: string; done?: string | false }[]
  value: T
  onChange: (value: T) => void
  /** À la suite, sur la même ligne : un choix à part (`Chip`). */
  children?: ReactNode
}): ReactElement {
  return (
    <div
      role="group"
      aria-label={label}
      data-scroll-x
      className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-1 pb-2.5"
    >
      {options.map((option) => (
        <Chip
          key={option.value}
          pressed={option.value === value}
          name={option.done ? `${option.label}, ${option.done}` : undefined}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.done && <IconCheck size={16} strokeWidth={2.5} className="flex-none" />}
        </Chip>
      ))}
      {children}
    </div>
  )
}

export function Chip({
  pressed,
  name,
  onClick,
  children
}: {
  pressed: boolean
  /** Pour le lecteur d'écran, quand le texte ne dit pas tout. */
  name?: string
  onClick: () => void
  children: ReactNode
}): ReactElement {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={name}
      onClick={onClick}
      className={cn(
        'flex min-h-11 min-w-11 flex-none items-center justify-center gap-1 rounded-full border px-4 text-sm font-semibold whitespace-nowrap',
        pressed ? 'border-gray-100 bg-gray-100 text-gray-950' : 'border-gray-700 text-gray-300'
      )}
    >
      {children}
    </button>
  )
}
