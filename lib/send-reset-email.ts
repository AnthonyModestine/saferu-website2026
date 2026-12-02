/**
 * Send password reset email via Resend.
 * Set RESEND_API_KEY in env. Optionally set RESEND_FROM (e.g. "SaferU <support@saferu.com>").
 */

const RESEND_API_KEY = process.env.RESEND_API_KEY

function getFromAddress(): string {
  const configured = process.env.RESEND_FROM?.trim()
  if (configured) return configured
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "RESEND_FROM is required in production (e.g. SaferU <support@saferu.com>). Do not use onboarding@resend.dev."
    )
  }
  return "SaferU <onboarding@resend.dev>"
}

function formatResendError(message: string): string {
  const lower = message.toLowerCase()
  if (lower.includes("only send") || lower.includes("testing") || lower.includes("verify")) {
    return "Email could not be sent. Verify saferu.com in Resend, add Resend DNS records at your DNS host, and set RESEND_FROM=SaferU <support@saferu.com> on Vercel (saferu-backend)."
  }
  if (lower.includes("api key") || lower.includes("unauthorized")) {
    return "Email is not configured correctly. Check RESEND_API_KEY on Vercel (saferu-backend project)."
  }
  return message
}

/** Shared Resend HTML sender (password reset, admin outreach, tests). */
export async function sendHtmlEmail(params: {
  to: string
  subject: string
  html: string
  text: string
}): Promise<{ ok: boolean; error?: string }> {
  if (!RESEND_API_KEY) {
    console.error("[send-email] RESEND_API_KEY is not set")
    return { ok: false, error: "Email is not configured. Add RESEND_API_KEY on Vercel." }
  }

  let from: string
  try {
    from = getFromAddress()
  } catch (e) {
    const message = e instanceof Error ? e.message : "Email sender is not configured."
    console.error("[send-email]", message)
    return { ok: false, error: message }
  }

  if (process.env.NODE_ENV === "production" && from.includes("@resend.dev")) {
    console.error("[send-email] RESEND_FROM must not use @resend.dev in production")
    return {
      ok: false,
      error:
        "Email sender is misconfigured for production. Set RESEND_FROM to a verified saferu.com address.",
    }
  }

  const { Resend } = await import("resend")
  const resend = new Resend(RESEND_API_KEY)

  try {
    const { error } = await resend.emails.send({
      from,
      to: [params.to.trim().toLowerCase()],
      subject: params.subject,
      html: params.html,
      text: params.text,
    })
    if (error) {
      console.error("[send-email] Resend error:", error)
      return { ok: false, error: formatResendError(error.message) }
    }
    return { ok: true }
  } catch (err) {
    console.error("[send-email] Failed to send:", err)
    const message = err instanceof Error ? err.message : "Failed to send email"
    return { ok: false, error: formatResendError(message) }
  }
}

export async function sendPasswordResetEmail(
  to: string,
  resetLink: string
): Promise<{ ok: boolean; error?: string }> {
  const subject = "Reset your SaferU password"
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; line-height: 1.5; color: #1a365d;">
      <p>You requested a password reset for your SaferU account.</p>
      <p><a href="${resetLink}" style="display:inline-block;background:#1470AF;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Reset your password</a></p>
      <p style="word-break:break-all;font-size:14px;color:#555;">Or copy this link:<br>${resetLink}</p>
      <p style="font-size:14px;color:#555;">This link expires in 1 hour. If you didn't request this, you can ignore this email.</p>
      <p>— SaferU</p>
    </div>
  `.trim()
  const text = `Reset your SaferU password: ${resetLink}\n\nThis link expires in 1 hour. If you didn't request this, ignore this email.`

  return sendHtmlEmail({ to, subject, html, text })
}

export async function sendEmailVerificationEmail(
  to: string,
  verifyLink: string
): Promise<{ ok: boolean; error?: string }> {
  const subject = "Verify your SaferU email"
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; line-height: 1.5; color: #1a365d;">
      <p>Thanks for creating a SaferU account.</p>
      <p>Click below to confirm this email. If you already signed in, you can keep using Press Center.</p>
      <p><a href="${verifyLink}" style="display:inline-block;background:#1470AF;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Verify email</a></p>
      <p style="word-break:break-all;font-size:14px;color:#555;">Or copy this link:<br>${verifyLink}</p>
      <p style="font-size:14px;color:#555;">This link expires in 24 hours. If you did not create an account, you can ignore this email.</p>
      <p>— SaferU</p>
    </div>
  `.trim()
  const text = `Verify your SaferU email: ${verifyLink}\n\nThis link expires in 24 hours. If you did not create an account, ignore this email.`

  return sendHtmlEmail({ to, subject, html, text })
}

/** Admin test email to verify Resend is working. */
export async function sendTestEmail(to: string): Promise<{ ok: boolean; error?: string }> {
  const subject = "SaferU email test"
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; line-height: 1.5; color: #1a365d;">
      <p>This is a test email from SaferU admin.</p>
      <p>If you received this, password reset emails should work for addresses allowed by your Resend domain setup.</p>
      <p>— SaferU</p>
    </div>
  `.trim()
  const text = "This is a test email from SaferU admin. If you received this, Resend is configured correctly."

  return sendHtmlEmail({ to, subject, html, text })
}
