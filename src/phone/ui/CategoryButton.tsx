/** La ligne d'une liste du catalogue : sa catégorie et son tri. */
import type { ReactElement } from 'react'
import { IconChevronDown } from './icons'

export function CategoryButton({
  label,
  onClick
}: {
  label: string
  onClick: () => void
}): ReactElement {
  return (
    <button
      type="button"
      aria-label={`Catégorie : ${label}`}
      onClick={onClick}
      className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-full border border-gray-700 px-4 text-left text-sm font-semibold max-[359px]:basis-full"
    >
      <span className="truncate">{label}</span>
      <IconChevronDown size={18} className="flex-none text-gray-400" />
    </button>
  )
}

export function SortSelect({
  options,
  value,
  onChange
}: {
  options: readonly { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
}): ReactElement {
  return (
    <select
      aria-label="Trier"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="min-h-11 flex-none rounded-full border border-gray-700 bg-surface px-3 text-sm font-semibold"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}
