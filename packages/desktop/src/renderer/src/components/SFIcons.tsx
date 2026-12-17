import React from 'react';

interface IconProps {
  className?: string;
}

/** Custom minimal geometric Kite brand mark */
export const KiteLogo: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <path
      d="M12 2.5L20.5 10.5L12 21.5L3.5 10.5L12 2.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M12 2.5V21.5M3.5 10.5H20.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      opacity="0.45"
    />
  </svg>
);

/** Apple SF Symbols style vector icons (1.6px stroke, rounded caps & joins) */
export const SFCompassIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M15.6 8.4L13.5 13.5L8.4 15.6L10.5 10.5L15.6 8.4Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

export const SFLayersIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <path
      d="M12 3.5L20.5 8.2L12 12.9L3.5 8.2L12 3.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M3.5 12.2L12 16.9L20.5 12.2"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M3.5 16.2L12 20.9L20.5 16.2"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const SFTerminalIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <rect x="3" y="4.5" width="18" height="15" rx="3.5" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M7.5 9.5L10.5 12L7.5 14.5M12.5 14.5H16.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const SFShieldCheckIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <path
      d="M12 3L19.5 6.2V11.8C19.5 16.4 16.3 19.9 12 21.2C7.7 19.9 4.5 16.4 4.5 11.8V6.2L12 3Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M9 12.2L11.1 14.3L15.3 9.8"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const SFSparkleIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <path
      d="M12 3L14.2 9.8L21 12L14.2 14.2L12 21L9.8 14.2L3 12L9.8 9.8L12 3Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

export const SFCodeIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <path
      d="M8.5 8L4 12L8.5 16M15.5 8L20 12L15.5 16M13.5 5.5L10.5 18.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const SFBugIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <rect x="7.5" y="7" width="9" height="12" rx="4.5" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M9.5 4.5L11 7M14.5 4.5L13 7M4 11H7.5M16.5 11H20M4.5 16H7.5M16.5 16H19.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

export const SFPaletteIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <path
      d="M12 3.5C7.3 3.5 3.5 7.2 3.5 11.8C3.5 16.4 7.3 20 12 20C13.2 20 14 19.2 14 18.2C14 17.7 13.8 17.3 13.6 16.9C13.4 16.5 13.7 16 14.2 16H16.2C18.6 16 20.5 14.2 20.5 11.8C20.5 7.2 16.7 3.5 12 3.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <circle cx="8.5" cy="10.5" r="1" fill="currentColor" />
    <circle cx="11.5" cy="8" r="1" fill="currentColor" />
    <circle cx="15.2" cy="9.2" r="1" fill="currentColor" />
  </svg>
);

export const SFPersonIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <circle cx="12" cy="8.2" r="3.6" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M5.5 19.2C6.4 15.9 9 14.2 12 14.2C15 14.2 17.6 15.9 18.5 19.2"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

export const SFDocIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <path
      d="M6.5 4.5H14L18.5 9V19.5C18.5 20.1 18.1 20.5 17.5 20.5H6.5C5.9 20.5 5.5 20.1 5.5 19.5V5.5C5.5 4.9 5.9 4.5 6.5 4.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path d="M9 12.5H15M9 16H13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const SFSidebarRightIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="3" stroke="currentColor" strokeWidth="1.6" />
    <path d="M14.5 4.5V19.5" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

export const SFBranchIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className}>
    <circle cx="7" cy="6.5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
    <circle cx="7" cy="17.5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
    <circle cx="17" cy="9.5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M7 8.7V15.3M17 11.7C17 14.5 14.5 15.5 7 15.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

export const ROLE_ICON_PRESETS = [
  {
    key: 'compass',
    label: '需求/产品',
    bg: 'bg-gradient-to-br from-amber-50 to-amber-100/80 text-amber-700 ring-amber-600/20',
    Icon: SFCompassIcon,
  },
  {
    key: 'layers',
    label: '架构/设计',
    bg: 'bg-gradient-to-br from-violet-50 to-violet-100/80 text-violet-700 ring-violet-600/20',
    Icon: SFLayersIcon,
  },
  {
    key: 'terminal',
    label: '研发/终端',
    bg: 'bg-gradient-to-br from-sky-50 to-sky-100/80 text-sky-700 ring-sky-600/20',
    Icon: SFTerminalIcon,
  },
  {
    key: 'shield',
    label: '评审/安全',
    bg: 'bg-gradient-to-br from-emerald-50 to-emerald-100/80 text-emerald-700 ring-emerald-600/20',
    Icon: SFShieldCheckIcon,
  },
  {
    key: 'code',
    label: '前端/代码',
    bg: 'bg-gradient-to-br from-blue-50 to-blue-100/80 text-blue-700 ring-blue-600/20',
    Icon: SFCodeIcon,
  },
  {
    key: 'palette',
    label: '视觉/交互',
    bg: 'bg-gradient-to-br from-pink-50 to-pink-100/80 text-pink-700 ring-pink-600/20',
    Icon: SFPaletteIcon,
  },
  {
    key: 'bug',
    label: '测试/排障',
    bg: 'bg-gradient-to-br from-rose-50 to-rose-100/80 text-rose-700 ring-rose-600/20',
    Icon: SFBugIcon,
  },
  {
    key: 'sparkle',
    label: '通用助手',
    bg: 'bg-gradient-to-br from-zinc-50 to-zinc-100 text-zinc-600 ring-zinc-500/15',
    Icon: SFSparkleIcon,
  },
] as const;

export function resolveRoleIconKey(avatar?: string | null, roleKey?: string | null): string {
  if (avatar && ROLE_ICON_PRESETS.some((p) => p.key === avatar)) return avatar;
  if (roleKey === 'clarifier') return 'compass';
  if (roleKey === 'arch') return 'layers';
  if (roleKey === 'dev') return 'terminal';
  if (roleKey === 'reviewer') return 'shield';
  return 'sparkle';
}

export const RoleAvatarBadge: React.FC<{
  avatar?: string | null;
  roleKey?: string | null;
  size?: 'xs' | 'sm' | 'md';
  halo?: boolean;
}> = ({ avatar, roleKey, size = 'md', halo = false }) => {
  const key = resolveRoleIconKey(avatar, roleKey);
  const preset = ROLE_ICON_PRESETS.find((p) => p.key === key) ?? ROLE_ICON_PRESETS[7];
  const Icon = preset.Icon;
  const dims =
    size === 'xs'
      ? 'h-5 w-5 rounded-[6px]'
      : size === 'sm'
        ? 'h-6 w-6 rounded-[8px]'
        : 'h-8 w-8 rounded-[10px]';
  const iconDims = size === 'xs' ? 'h-3 w-3' : size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ring-1 ring-inset shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_1px_2px_rgba(0,0,0,0.04)] ${dims} ${preset.bg} ${halo ? 'breathe-halo' : ''}`}
    >
      <Icon className={iconDims} />
    </span>
  );
};
