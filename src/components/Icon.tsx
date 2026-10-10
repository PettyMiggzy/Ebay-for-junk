const P: Record<string, string> = {
  home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  gavel: 'M14 4l6 6-3 3-6-6zM9 9l6 6M4 20h9M7 17l-3 3',
  plus: 'M12 5v14M5 12h14',
  dash: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  clock: 'M12 7v5l3 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
  pin: 'M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  check: 'M4 12l5 5L20 6',
  x: 'M6 6l12 12M18 6L6 18',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.500l6.100-.9z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  truck: 'M2 6h11v10H2zM13 9h5l3 3v4h-8zM6 19a1.700 1.700 0 1 0 0-.1zM17 19a1.700 1.700 0 1 0 0-.1z',
  share: 'M12 15V4M8 8l4-4 4 4M5 12v8h14v-8',
  chevron: 'M9 5l7 7-7 7',
  back: 'M15 5l-7 7 7 7',
  camera: 'M3 8h4l2-3h6l2 3h4v12H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  trophy: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H3v2a4 4 0 0 0 4 4M17 6h4v2a4 4 0 0 1-4 4M12 14v4M8 21h8',
  people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2 20c0-3.500 3-5.500 7-5.500s7 2 7 5.500M17 4.500a3.500 3.500 0 0 1 0 6.500M19 14.500c2 .8 3 2.400 3 5.500',
  cal: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  tag: 'M3 12V4h8l10 10-8 8zM7.500 8.500h.01',
  heart: 'M12 20.500S3.500 15.500 3.500 9.300A4.800 4.800 0 0 1 12 6.700a4.800 4.800 0 0 1 8.500 2.600c0 6.200-8.500 11.200-8.500 11.200z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.300-4.300',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list: 'M4 6h16M4 12h16M4 18h16',
  filter: 'M3 5h18M6 12h12M10 19h4',
  chat: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
}
export default function Icon({ n, s = 20, c }: { n: keyof typeof P | string; s?: number; c?: string }) {
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c ?? 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[n] ?? ''} />
    </svg>
  )
}
