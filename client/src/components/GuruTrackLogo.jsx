export function GuruTrackLogo({ size = 28, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect x="2" y="4" width="28" height="24" rx="4" fill="#091315" />
      <path
        d="M16.5 11.5C13.7 11.5 11.5 13.5 11.5 16C11.5 18.5 13.7 20.5 16.5 20.5C18.6 20.5 20.2 19.3 20.7 17.5H16.5V15.3H23V16.2C23 20 20.2 22.8 16.5 22.8C12.4 22.8 9.2 19.8 9.2 16C9.2 12.2 12.4 9.2 16.5 9.2C18.9 9.2 21 10.2 22.3 11.9L20.4 13.3C19.5 12.2 18.1 11.5 16.5 11.5Z"
        fill="#EAE4D4"
      />
    </svg>
  );
}
