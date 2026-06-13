interface IconProps {
  size?: number;
}

function Svg({ size = 22, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function IconHome(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3 10.8 12 3l9 7.8" />
      <path d="M5.5 9.5V21h13V9.5" />
      <path d="M10 21v-6h4v6" />
    </Svg>
  );
}

export function IconSwipe(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="8" y="3.5" width="12.5" height="16" rx="2.5" />
      <path d="M4.5 7.5v11a2.5 2.5 0 0 0 2.5 2.5h8" />
      <path d="M12 9l2.5 2.5L17 9" />
    </Svg>
  );
}

export function IconList(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M8.5 6h12M8.5 12h12M8.5 18h12" />
      <circle cx="4" cy="6" r="1" fill="currentColor" />
      <circle cx="4" cy="12" r="1" fill="currentColor" />
      <circle cx="4" cy="18" r="1" fill="currentColor" />
    </Svg>
  );
}

export function IconDoc(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6 2.5h8.5L20 8v13.5H6z" />
      <path d="M14 2.5V8h6" />
      <path d="M9 13h8M9 17h5" />
    </Svg>
  );
}

export function IconGear(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 7h9M17.5 7H20" />
      <circle cx="15" cy="7" r="2.2" />
      <path d="M4 17h3M11.5 17H20" />
      <circle cx="9" cy="17" r="2.2" />
    </Svg>
  );
}
