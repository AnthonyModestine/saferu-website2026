import type { Metadata } from "next"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  title: "Sign in - SaferU",
}

export default function SignInLayout({ children }: { children: React.ReactNode }) {
  return children
}
