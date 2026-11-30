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
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&family=Montserrat:ital,wght@0,700;0,800;1,900&family=Playfair+Display:ital,wght@0,600;0,700;1,600;1,700&family=Space+Mono:wght@400;700&display=swap"
        />
      </head>
      <body className="min-h-screen bg-[#0f0f14] text-[#e8e8f0] antialiased">
        {children}
      </body>
    </html>
  );
}
