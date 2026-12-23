import { resolveApiAssetUrl } from '../lib/api';

export function SchoolLogoBadge({ school, size = 'md' }) {
  const dims =
    size === 'lg'
      ? 'h-14 w-14 text-base'
      : size === 'sm'
      ? 'h-8 w-8 text-xs'
      : 'h-10 w-10 text-sm';

  if (school?.logoUrl) {
    return (
      <img
        src={resolveApiAssetUrl(school.logoUrl)}
        alt={`${school.name || 'School'} logo`}
        className={`${dims} rounded-lg object-contain bg-white border border-zinc-200 p-0.5 shrink-0`}
      />
    );
  }

  const code = (school?.code || 'ID').slice(0, 3).toUpperCase();
  return (
    <div
      title="Replaceable School Logo Placeholder"
      className={`${dims} rounded-lg bg-emerald-50 border border-dashed border-emerald-400 text-emerald-800 font-bold flex items-center justify-center shrink-0 select-none`}
    >
      {code}
    </div>
  );
}
