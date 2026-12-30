import Link from "next/link";
export default function Home() {
  return (
    <main className="center">
      <h1>TableFlow</h1>
      <p className="muted">Guests: scan the QR code on your table to see the menu and order.</p>
      <Link className="btn primary" href="/admin">Restaurant sign in</Link>
    </main>
  );
}
