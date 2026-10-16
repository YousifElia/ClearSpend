import {
  ArrowLeftRight,
  Briefcase,
  Bus,
  CircleDashed,
  CirclePlus,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Landmark,
  Laptop,
  Plane,
  Plug,
  Repeat,
  ShoppingBag,
  ShoppingBasket,
  Tag,
  Ticket,
  TrendingUp,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { cn } from '../../lib/cn';

/** Colour for spending with no category: a theme token, not a fixed value. */
export const UNCATEGORIZED_COLOR = 'var(--cs-uncategorized)';

const ICONS: Record<string, LucideIcon> = {
  home: House,
  'shopping-basket': ShoppingBasket,
  utensils: Utensils,
  bus: Bus,
  plug: Plug,
  'shopping-bag': ShoppingBag,
  ticket: Ticket,
  'heart-pulse': HeartPulse,
  'graduation-cap': GraduationCap,
  repeat: Repeat,
  plane: Plane,
  landmark: Landmark,
  'circle-dashed': CircleDashed,
  briefcase: Briefcase,
  laptop: Laptop,
  gift: Gift,
  'trending-up': TrendingUp,
  'circle-plus': CirclePlus,
  tag: Tag,
  transfer: ArrowLeftRight,
};

export function CategoryIcon({ icon, color, size = 'md', className }: { icon: string; color: string; size?: 'sm' | 'md'; className?: string }) {
  const Icon = ICONS[icon] ?? Tag;
  return (
    <span
      className={cn('cat-chip inline-flex shrink-0 items-center justify-center rounded-lg', size === 'sm' ? 'size-7' : 'size-9', className)}
      style={{ '--cat': color } as CSSProperties}
      aria-hidden="true"
    >
      <Icon className={size === 'sm' ? 'size-3.5' : 'size-4'} strokeWidth={2} />
    </span>
  );
}

export function ColorDot({ color, className }: { color: string; className?: string }) {
  return <span className={cn('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ backgroundColor: color }} aria-hidden="true" />;
}
