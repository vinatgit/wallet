'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './ui'

export type DropdownOption = { value: string; label: string; color?: string; group?: string }

type CommonProps = {
  options: DropdownOption[]
  ariaLabel: string
  icon?: ReactNode
  /** 'filter' matches the filter-bar controls; 'pill' is the compact colored chip used in tables. */
  variant?: 'filter' | 'pill'
  color?: string
}
type SingleProps = CommonProps & { multiple?: false; value: string; onChange: (value: string) => void }
type MultiProps = CommonProps & {
  multiple: true
  value: string[]
  onChange: (value: string[]) => void
  /** Shown when nothing is selected, e.g. "All categories". */
  allLabel: string
  /** Plural noun for the "3 categories" summary. */
  noun: string
}

const MENU_MAX_HEIGHT = 320

export default function Dropdown(props: SingleProps | MultiProps) {
  const { options, ariaLabel, icon, variant = 'filter', color } = props
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ left: number; top?: number; bottom?: number; minWidth: number }>({ left: 0, top: 0, minWidth: 0 })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const selected = props.multiple ? props.value : [props.value]
  const summary = props.multiple
    ? props.value.length === 0
      ? props.allLabel
      : props.value.length === 1
        ? options.find(option => option.value === props.value[0])?.label ?? props.allLabel
        : `${props.value.length} ${props.noun}`
    : options.find(option => option.value === props.value)?.label ?? ''

  function openMenu() {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    const estimated = Math.min(MENU_MAX_HEIGHT, options.length * 34 + (props.multiple ? 56 : 12))
    const below = window.innerHeight - rect.bottom
    // The menu is fixed-positioned so it isn't clipped by scrolling tables; flip it up near the bottom of the screen.
    setPosition(below < estimated + 8 && rect.top > below
      ? { left: rect.left, bottom: window.innerHeight - rect.top + 4, minWidth: rect.width }
      : { left: rect.left, top: rect.bottom + 4, minWidth: rect.width })
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open])

  function choose(value: string) {
    if (props.multiple) {
      props.onChange(props.value.includes(value) ? props.value.filter(item => item !== value) : [...props.value, value])
    } else {
      props.onChange(value)
      setOpen(false)
      triggerRef.current?.focus()
    }
  }

  const pillStyle = variant === 'pill' && color ? { backgroundColor: `${color}18`, borderColor: `${color}45`, color } : undefined

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`wallet-dropdown-trigger ${variant} ${open ? 'open' : ''} ${props.multiple && props.value.length ? 'has-value' : ''}`}
        style={pillStyle}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={event => { event.stopPropagation(); if (open) setOpen(false); else openMenu() }}
      >
        {icon}
        <span className="wallet-dropdown-label">{summary}</span>
        <Icon name="chevron" size={variant === 'pill' ? 12 : 15}/>
      </button>
      {/* Rendered on <body>: inside a <label>, Safari forwards option clicks to the trigger and reopens the menu. */}
      {open && createPortal(<div
        ref={menuRef}
        className="wallet-dropdown-menu"
        role="listbox"
        aria-multiselectable={props.multiple || undefined}
        aria-label={ariaLabel}
        style={{ left: position.left, top: position.top, bottom: position.bottom, minWidth: Math.max(position.minWidth, 180), maxHeight: MENU_MAX_HEIGHT }}
        onMouseDown={event => event.stopPropagation()}
      >
        {props.multiple && <button type="button" className={`wallet-dropdown-option ${props.value.length === 0 ? 'selected' : ''}`} onClick={() => props.onChange([])}>
          <span className="wallet-dropdown-check">{props.value.length === 0 && '✓'}</span>
          <span>{props.allLabel}</span>
        </button>}
        {options.map((option, index) => {
          const isSelected = selected.includes(option.value)
          const showGroup = option.group && option.group !== options[index - 1]?.group
          return <div key={option.value}>
            {showGroup && <div className="wallet-dropdown-group">{option.group}</div>}
            <button type="button" role="option" aria-selected={isSelected} className={`wallet-dropdown-option ${isSelected ? 'selected' : ''}`} onClick={() => choose(option.value)}>
              {props.multiple
                ? <span className={`wallet-dropdown-box ${isSelected ? 'on' : ''}`}>{isSelected && '✓'}</span>
                : <span className="wallet-dropdown-check">{isSelected && '✓'}</span>}
              {option.color && <span className="wallet-dropdown-swatch" style={{ backgroundColor: option.color }}/>}
              <span>{option.label}</span>
            </button>
          </div>
        })}
        {props.multiple && props.value.length > 0 && <div className="wallet-dropdown-footer">
          <span>{props.value.length} selected</span>
          <button type="button" className="text-button" onClick={() => props.onChange([])}>Clear</button>
        </div>}
      </div>, document.body)}
    </>
  )
}
