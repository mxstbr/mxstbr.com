import { GeistSans } from 'geist/font/sans'
import './skiing.css'

export const metadata = {
  title: 'Fall Line — Endless Skiing',
  description:
    'Carve an endless mountain, chase race gates and land tricks in this third-person skiing game.',
}

export default function SkiLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.className}>
      <body>{children}</body>
    </html>
  )
}
