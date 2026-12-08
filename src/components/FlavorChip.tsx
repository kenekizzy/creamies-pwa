import { getFlavorChipClass } from '../services/calculations';

interface FlavorChipProps {
  flavor: string;
  quantity?: number;
  size?: 'xs' | 'sm';
  className?: string;
}

export function FlavorChip({
  flavor,
  quantity,
  size = 'sm',
  className = '',
}: FlavorChipProps) {
  const sizeClass =
    size === 'xs'
      ? 'px-1.5 py-0.5 text-[10px] rounded-md'
      : 'px-2 py-0.5 text-[11px] rounded-lg';

  return (
    <span
      className={`inline-flex items-center font-bold whitespace-nowrap ${sizeClass} ${getFlavorChipClass(flavor)} ${className}`}
    >
      {quantity !== undefined ? `${quantity}× ` : ''}
      {flavor}
    </span>
  );
}
