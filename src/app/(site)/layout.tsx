// Placeholder for the existing website. When merging into the website project, the website's
// root layout moves here (app/(site)/layout.tsx) so /admin can have its own layout.
export const metadata = { title: "Royal Doctor" };
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
