import type { ReactNode } from 'react'
import styles from './AppIcon.module.css'

/** Shared, code-native icons. Unknown registry apps retain their supplied symbol. */
export function AppIcon({
  appId,
  fallback = '◇',
}: {
  appId: string
  fallback?: string
}) {
  const paths: Record<string, ReactNode> = {
    about: (
      <>
        <rect
          x="12"
          y="10"
          width="40"
          height="44"
          rx="9"
          fill="white"
          fillOpacity=".95"
        />
        <path
          d="M24 23h10a6 6 0 0 1 0 12H24zm0 12h12a6 6 0 0 1 0 12H24z"
          fill="none"
          stroke="#514ac7"
          strokeWidth="4"
          strokeLinejoin="round"
        />
      </>
    ),
    files: (
      <>
        <path
          d="M7 18a5 5 0 0 1 5-5h14l5 6h21a5 5 0 0 1 5 5v25a5 5 0 0 1-5 5H12a5 5 0 0 1-5-5z"
          fill="#bfe8ff"
        />
        <path
          d="M7 27a5 5 0 0 1 5-5h40a5 5 0 0 1 5 5v22a5 5 0 0 1-5 5H12a5 5 0 0 1-5-5z"
          fill="#fff"
          fillOpacity=".92"
        />
        <path d="M12 27h40" stroke="#d8f0ff" strokeWidth="2" />
      </>
    ),
    terminal: (
      <>
        <rect
          x="7"
          y="11"
          width="50"
          height="43"
          rx="7"
          fill="#16232e"
          stroke="#ffffff60"
          strokeWidth="1.5"
        />
        <path
          d="m17 25 8 7-8 7m16 1h13"
          fill="none"
          stroke="#c2f5dd"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="14" cy="17" r="1.5" fill="#ff938b" />
        <circle cx="20" cy="17" r="1.5" fill="#ffd27b" />
        <circle cx="26" cy="17" r="1.5" fill="#90d9ae" />
      </>
    ),
    'code-editor': (
      <>
        <path
          d="m25 21-12 11 12 11m14-22 12 11-12 11m-4-27-6 32"
          fill="none"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
    notes: (
      <>
        <rect x="12" y="9" width="40" height="47" rx="6" fill="#fffcf1" />
        <path d="M12 15a6 6 0 0 1 6-6h28a6 6 0 0 1 6 6v8H12z" fill="#ffe299" />
        <path
          d="M20 31h24m-24 8h24m-24 8h16"
          stroke="#a58e63"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </>
    ),
    settings: (
      <>
        <path
          d="m28 10 8 0 2 7 6 3 7-2 4 7-5 5v6l5 5-4 7-7-2-6 3-2 7h-8l-2-7-6-3-7 2-4-7 5-5v-6l-5-5 4-7 7 2 6-3z"
          fill="#f7f9ff"
        />
        <circle cx="32" cy="33" r="10" fill="#7e8ba0" />
        <circle cx="32" cy="33" r="6" fill="#d5dce7" />
      </>
    ),
  }
  return (
    <span className={styles.icon} data-icon-app={appId} aria-hidden="true">
      {paths[appId] ? (
        <svg viewBox="0 0 64 64" focusable="false">
          {paths[appId]}
        </svg>
      ) : (
        fallback
      )}
    </span>
  )
}
