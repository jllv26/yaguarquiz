import { forwardRef, type ButtonHTMLAttributes, type CSSProperties } from 'react'
import { cn } from '../../lib/cn'
import { useFormal } from '../../lib/formal'

type Variant = 'primary' | 'secondary' | 'success' | 'danger' | 'gold' | 'ghost'
type Size = 'sm' | 'md' | 'lg' | 'xl'

const VARIANTS: Record<Variant, { cls: string; edge?: string }> = {
  primary: { cls: 'bg-uap-blue text-white', edge: '#0d1a33' },
  secondary: { cls: 'bg-surface-2 text-ink border border-line', edge: 'rgb(20 33 61 / 0.18)' },
  success: { cls: 'bg-uap-green text-white', edge: '#0f4a24' },
  danger: { cls: 'bg-uap-red text-white', edge: '#5a0f0f' },
  gold: { cls: 'bg-uap-gold text-uap-blue-900', edge: '#8f7020' },
  ghost: { cls: 'bg-transparent text-ink hover:bg-ink/5 !shadow-none' },
}

const SIZES: Record<Size, string> = {
  sm: 'h-10 px-4 text-sm rounded-xl',
  md: 'h-12 px-6 text-base rounded-2xl',
  lg: 'h-14 px-8 text-lg rounded-2xl',
  xl: 'h-16 px-10 text-xl rounded-3xl',
}

// Panel del docente: plano, compacto y sobrio
const FORMAL: Record<Variant, string> = {
  primary: 'bg-[#1F3864] text-white hover:bg-[#16294A] dark:bg-sky-600 dark:hover:bg-sky-500',
  secondary: 'bg-surface-2 text-ink border border-line hover:bg-ink/[0.04]',
  success: 'bg-[#1B7339] text-white hover:bg-[#155c2d]',
  danger: 'bg-[#8B1A1A] text-white hover:bg-[#721515]',
  gold: 'bg-[#C9A23A] text-[#16294A] hover:bg-[#b8922f]',
  ghost: 'bg-transparent text-ink hover:bg-ink/5',
}
const FORMAL_SIZES: Record<Size, string> = {
  sm: 'h-9 px-3 text-sm rounded-md',
  md: 'h-10 px-4 text-sm rounded-lg',
  lg: 'h-11 px-5 text-base rounded-lg',
  xl: 'h-12 px-6 text-base rounded-lg',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  block?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', block, className, style, children, ...rest },
  ref,
) {
  const v = VARIANTS[variant]
  const formal = useFormal()
  if (formal)
    return (
      <button
        ref={ref}
        className={cn(
          'inline-flex select-none items-center justify-center gap-2 font-sans font-semibold shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          variant === 'ghost' && 'shadow-none',
          FORMAL[variant],
          FORMAL_SIZES[size],
          block && 'w-full',
          className,
        )}
        style={style}
        {...rest}
      >
        {children}
      </button>
    )
  return (
    <button
      ref={ref}
      className={cn(
        'inline-flex select-none items-center justify-center gap-2 font-display font-bold tracking-tight',
        variant !== 'ghost' && 'btn-3d',
        v.cls,
        SIZES[size],
        block && 'w-full',
        className,
      )}
      style={{ ...(v.edge ? ({ '--btn-edge': v.edge } as CSSProperties) : {}), ...style }}
      {...rest}
    >
      {children}
    </button>
  )
})
