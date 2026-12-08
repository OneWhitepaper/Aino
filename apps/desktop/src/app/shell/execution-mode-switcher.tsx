import { ChevronDown } from 'lucide-react'

import { BrandMark } from '@/components/brand-mark'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

interface ExecutionModeSwitcherProps {
  otherItems?: Array<{ id: string; title: string; description?: string }>
  onSelectPane?: (id: string) => void
  onOpenChange?: (open: boolean) => void
}

/** The brand stays static unless the host provides other navigation panes. */
export function ExecutionModeSwitcher({ otherItems = [], onSelectPane, onOpenChange }: ExecutionModeSwitcherProps) {
  const brand = (
    <>
      <BrandMark className="aino-sidebar-mode-logo" />
      <span className="aino-sidebar-mode-title">Aino</span>
    </>
  )

  if (otherItems.length === 0) {
    return <div className="aino-sidebar-mode-static">{brand}</div>
  }

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Aino"
          className="aino-sidebar-mode-trigger"
          onPointerDown={event => event.stopPropagation()}
          type="button"
        >
          {brand}
          <ChevronDown className="aino-sidebar-mode-chevron" size={13} strokeWidth={1.65} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" aria-label="Aino" className="aino-sidebar-mode-menu" sideOffset={6}>
        <DropdownMenuRadioGroup onValueChange={onSelectPane} value="sessions">
          <DropdownMenuRadioItem className="aino-sidebar-mode-item" value="sessions">
            <span className="aino-sidebar-mode-item-title">Aino</span>
          </DropdownMenuRadioItem>
          {otherItems.map(item => (
            <DropdownMenuRadioItem className="aino-sidebar-mode-item" key={item.id} value={item.id}>
              <span className="aino-sidebar-mode-copy">
                <span className="aino-sidebar-mode-item-title">{item.title}</span>
                {item.description && <span className="aino-sidebar-mode-description">{item.description}</span>}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
