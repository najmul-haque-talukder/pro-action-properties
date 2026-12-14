export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>ProAction Properties — Short-Sale Pipeline &amp; Checklist CRM</title>
        <meta
          name="description"
          content="ProAction Properties Short-Sale Pipeline, Customizable Stage Checklists & GoHighLevel Integration CRM"
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <link rel="stylesheet" href="/vendor/flaticon/css/regular/rounded.css" />
        <link rel="stylesheet" href="/vendor/flaticon/css/solid/rounded.css" />
        <link rel="icon" href="/api/branding/favicon" />
        <link rel="stylesheet" href="/styles.css" />
      </head>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
