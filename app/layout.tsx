import type { Metadata } from 'next';
import { Suspense } from 'react';
import Workspace from '../components/Workspace';
import './globals.css';
import './theme.css';

export const metadata: Metadata = {
  title: 'Cordspace',
  description: 'Your place to talk and hang out.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <Suspense fallback={<div role="status">Loading workspace…</div>}>
          <Workspace />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
