/** Les icônes des maquettes qui manquent à celles du PC, avec la même base. */
import type { ReactElement, SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 22, ...rest }: IconProps): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...rest
  }
}

/** Un écran sur pied : celui du PC est un vieux poste à antenne. */
export const IconTvScreen = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <rect x="3" y="5" width="18" height="12" rx="2" />
    <path d="M8 21h8" />
  </svg>
)

export const IconPc = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <rect x="4" y="4" width="16" height="11" rx="2" />
    <path d="M2 20h20" />
  </svg>
)

export const IconPhone = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <path d="M11 18h2" />
  </svg>
)

export const IconRemote = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <rect x="7" y="2.5" width="10" height="19" rx="3" />
    <circle cx="12" cy="8" r="1.8" />
    <path d="M10.5 13.5h3M10.5 17h3" />
  </svg>
)

export const IconMore = (p: IconProps): ReactElement => (
  <svg {...base({ strokeWidth: 3, ...p })}>
    <path d="M5 12h.01M12 12h.01M19 12h.01" />
  </svg>
)

export const IconChevronLeft = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M15 6l-6 6 6 6" />
  </svg>
)

/** Le contour seul : l'étoile du PC est toujours pleine. */
export const IconStarOutline = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
  </svg>
)

export const IconChevronDown = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
)

export const IconArrowUp = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
)

export const IconChevronUp = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M6 15l6-6 6 6" />
  </svg>
)

export const IconChevronRight = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M9 6l6 6-6 6" />
  </svg>
)

/** La touche « Retour » d'une télécommande. */
export const IconBack = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M9 6l-5 5 5 5" />
    <path d="M4 11h11a5 5 0 0 1 0 10h-3" />
  </svg>
)

export const IconKeyboard = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
  </svg>
)

/** Passer de la TV au PC, et retour. */
export const IconSwap = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" />
  </svg>
)

/** Deux boîtiers empilés : les sources IPTV. */
export const IconSources = (p: IconProps): ReactElement => (
  <svg {...base(p)}>
    <path d="M4 6h16v5H4zM4 14h16v5H4zM7.5 8.5h.01M7.5 16.5h.01" />
  </svg>
)
