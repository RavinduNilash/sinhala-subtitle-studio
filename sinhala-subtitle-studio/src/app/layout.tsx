import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Sinhala Subtitle Studio',
  description:
    'Web-based video editor for crisp, animated Sinhala subtitles on promos and reels.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="si" className="dark">
      <body className="min-h-screen bg-[#0f0f14] text-[#e8e8f0] antialiased">
        {children}
      </body>
    </html>
  );
}
