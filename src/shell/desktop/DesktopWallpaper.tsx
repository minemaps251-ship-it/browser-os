import { useId } from 'react'
import styles from './DesktopWallpaper.module.css'

export function DesktopWallpaper() {
  const id = useId()
  return (
    <svg
      className={styles.wallpaper}
      viewBox="0 0 1600 1000"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`${id}-sky`} x2="0.8" y2="1">
          <stop stopColor="var(--wallpaper-base)" />
          <stop offset="1" stopColor="var(--wallpaper-rear)" />
        </linearGradient>
        <linearGradient id={`${id}-middle`} x2="0.7" y2="1">
          <stop stopColor="var(--wallpaper-middle)" />
          <stop offset="1" stopColor="var(--wallpaper-front)" />
        </linearGradient>
        <linearGradient id={`${id}-front`} x2="1" y2="1">
          <stop stopColor="var(--wallpaper-front)" />
          <stop offset="1" stopColor="var(--wallpaper-edge)" />
        </linearGradient>
        <radialGradient id={`${id}-light`}>
          <stop stopColor="#fff" stopOpacity=".42" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="1000" fill={`url(#${id}-sky)`} />
      <ellipse cx="370" cy="180" rx="760" ry="650" fill={`url(#${id}-light)`} />
      <path
        d="M-200 930C180 260 500 780 890 310S1440-80 1850 340V1100H-200Z"
        fill="var(--wallpaper-rear)"
      />
      <path
        d="M-200 1020C110 470 440 910 820 530S1390 60 1810 500V1100H-200Z"
        fill={`url(#${id}-middle)`}
      />
      <path
        d="M-160 1080C210 600 490 1080 920 690S1450 430 1770 610V1100H-160Z"
        fill={`url(#${id}-front)`}
      />
      <path
        d="M-100 1100C260 870 590 1110 1010 860S1470 720 1770 820V1100Z"
        fill="var(--wallpaper-edge)"
      />
      <path
        d="M-200 1020C110 470 440 910 820 530S1390 60 1810 500"
        fill="none"
        stroke="#fff"
        strokeOpacity=".15"
        strokeWidth="1.5"
      />
    </svg>
  )
}
