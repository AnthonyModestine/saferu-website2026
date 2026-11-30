/**
 * Preview-only Weekly Campaigns E2E driver (no secrets printed).
 * Auth: legitimate POST /api/admin/login with ADMIN_LOGIN_EMAIL + ADMIN_PASSWORD
 * from env / .env.local (never prints password values).
 *
 * Usage:
 *   node scripts/qa/_tmp-weekly-campaigns-preview-e2e.mjs
 */
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const DEPLOY =
  process.env.PREVIEW_URL ||
  "https://saferu-backend-git-staging-ai-8774f2-anthonys-projects-304858b5.vercel.app"
const BYPASS_FILE = join(tmpdir(), "saferu-preview-bypass.secret")
const COOKIE_JAR = join(tmpdir(), "saferu-admin-preview.cookies")
const OUT_DIR = join(tmpdir(), "saferu-weekly-e2e")
const VC = "C:\\Users\\antho\\AppData\\Roaming\\npm\\node_modules\\vercel\\dist\\vc.js"

function loadDotEnvLocal() {
  const env = {}
  const p = join(process.cwd(), ".env.local")
  if (!existsSync(p)) return env
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/)
    if (!m) continue
    let v = m[2]
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1)
    }
    env[m[1]] = v.replace(/\\n/g, "\n")
  }
  return env
}

function log(obj) {
  console.log(JSON.stringify(obj))
}

function vercelApi(pathAndQuery, curlArgs = []) {
  const bypass = existsSync(BYPASS_FILE)
    ? readFileSync(BYPASS_FILE, "utf8").trim()
    : ""
  const outFile = join(
    tmpdir(),
    `saferu-curl-${Date.now()}-${Math.random().toString(16).slice(2)}.out`
  )
  const args = [
    VC,
    "curl",
    pathAndQuery,
    "--deployment",
    DEPLOY,
    "--yes",
  ]
  if (bypass) {
    args.push("--protection-bypass", bypass)
  }
  args.push(
    "--",
    "-sS",
    "-b",
    COOKIE_JAR,
    "-c",
    COOKIE_JAR,
    "-o",
    outFile,
    "-w",
    "%{http_code}",
    ...curlArgs
  )
  const r = spawnSync("node", args, {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    cwd: process.cwd(),
  })
  const codeText = String(r.stdout || "").trim()
  const status = Number(codeText.slice(-3)) || 0
  let body = ""
  if (existsSync(outFile)) {
    body = readFileSync(outFile, "utf8")
    try {
      unlinkSync(outFile)
    } catch {
      /* ignore */
    }
  }
  if (r.status !== 0 && !body) {
    throw new Error(
      `vercel curl failed (${pathAndQuery}): ${(r.stderr || r.stdout || "").slice(0, 400)}`
    )
  }
  return { status, body, stderr: r.stderr }
}

function downloadUrl(url, filePath) {
  const r = spawnSync(
    "curl.exe",
    ["-sS", "-L", "-o", filePath, "-w", "%{http_code}", url],
    { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }
  )
  const status = Number(String(r.stdout || "").trim().slice(-3)) || 0
  return { status, bytes: existsSync(filePath) ? readFileSync(filePath).length : 0 }
}

function jsonOrThrow(label, res) {
  let data = null
  try {
    data = JSON.parse(res.body || "{}")
  } catch {
    throw new Error(
      `${label}: non-json status=${res.status} body=${String(res.body).slice(0, 220)}`
    )
  }
  if (res.status >= 400) {
    throw new Error(
      `${label}: HTTP ${res.status} ${JSON.stringify(data).slice(0, 500)}`
    )
  }
  return data
}

function campaignFrom(batch, campaignId) {
  return batch.campaigns.find((c) => c.id === campaignId) || batch.campaigns[0]
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  try {
    unlinkSync(COOKIE_JAR)
  } catch {
    /* ignore */
  }

  if (!existsSync(BYPASS_FILE)) {
    log({ ok: false, error: "bypass secret missing", BYPASS_FILE })
    process.exit(2)
  }

  const localEnv = loadDotEnvLocal()
  const identifier =
    process.env.ADMIN_LOGIN_EMAIL?.trim() ||
    localEnv.ADMIN_LOGIN_EMAIL?.trim() ||
    process.env.ADMIN_EMAIL?.trim() ||
    localEnv.ADMIN_EMAIL?.trim() ||
    "a@saferu.com"
  const password =
    process.env.ADMIN_PASSWORD?.trim() || localEnv.ADMIN_PASSWORD?.trim() || ""
  if (!password) {
    log({
      ok: false,
      error: "ADMIN_PASSWORD missing in env/.env.local — cannot use legitimate admin login",
      identifierPresent: Boolean(identifier),
      hint: "Set ADMIN_PASSWORD for Preview admin login; temporary preview-admin-session was removed",
    })
    process.exit(2)
  }

  const loginBodyPath = join(tmpdir(), `saferu-admin-login-${Date.now()}.json`)
  writeFileSync(
    loginBodyPath,
    JSON.stringify({ identifier, password }),
    { encoding: "utf8" }
  )
  log({
    step: "admin_login",
    deploy: DEPLOY,
    identifier,
    passwordPresent: true,
    passwordLen: password.length,
  })
  try {
    const login = vercelApi("/api/admin/login", [
      "-X",
      "POST",
      "-H",
      "Content-Type: application/json",
      "--data-binary",
      `@${loginBodyPath}`,
    ])
    const loginData = jsonOrThrow("admin_login", login)
    log({
      step: "admin_login_ok",
      ok: Boolean(loginData.ok),
      status: login.status,
    })
  } finally {
    try {
      unlinkSync(loginBodyPath)
    } catch {
      /* ignore */
    }
  }

  // Sanity: authenticated weekly-campaigns GET
  const probe = jsonOrThrow("auth_probe", vercelApi("/api/admin/weekly-campaigns"))
  log({
    step: "auth_probe_ok",
    hasLatest: Boolean(probe.latest),
    batchCount: Array.isArray(probe.batches) ? probe.batches.length : null,
  })

  log({ step: "plan_start" })
  const planned = jsonOrThrow(
    "plan",
    vercelApi("/api/admin/weekly-campaigns", [
      "-X",
      "POST",
      "-H",
      "Content-Type: application/json",
      "--data-binary",
      "{}",
    ])
  )
  let batch = planned.batch
  if (!batch?.id) throw new Error("plan returned no batch")
  log({
    step: "plan_done",
    batchId: batch.id,
    weekLabel: batch.weekLabel,
    campaigns: batch.campaigns.map((c) => ({
      id: c.id,
      title: c.title,
      theme: c.theme,
      posts: c.posts.map((p) => p.topic || p.headline),
    })),
  })

  let campaign =
    batch.campaigns.find((c) =>
      /package|porch|theft|holiday|festive|christmas|new\s*year|nye/i.test(
        `${c.title} ${c.summary} ${c.posts.map((p) => p.topic).join(" ")}`
      )
    ) || batch.campaigns[0]

  log({ step: "select", campaignId: campaign.id, title: campaign.title })
  batch = jsonOrThrow(
    "select",
    vercelApi("/api/admin/weekly-campaigns/edit", [
      "-X",
      "POST",
      "-H",
      "Content-Type: application/json",
      "--data-binary",
      JSON.stringify({
        action: "select",
        batchId: batch.id,
        campaignId: campaign.id,
      }),
    ])
  ).batch
  campaign = campaignFrom(batch, campaign.id)

  const blob = `${campaign.title} ${campaign.summary} ${campaign.posts
    .map((p) => p.topic)
    .join(" ")}`
  if (!/package|porch|pirate|theft/i.test(blob)) {
    log({ step: "nl_edit_holiday_package" })
    const edited = jsonOrThrow(
      "nl_edit",
      vercelApi("/api/admin/weekly-campaigns/edit", [
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          instruction:
            "Retitle and rewrite this campaign as Holiday Package Theft Prevention. Make posts festive holiday porch-pirate / package delivery safety themed. Keep educational agency tone.",
        }),
      ])
    )
    batch = edited.batch
    campaign = campaignFrom(batch, campaign.id)
    log({
      step: "nl_edit_done",
      title: campaign.title,
      topics: campaign.posts.map((p) => p.topic || p.headline),
      summary: edited.summary || null,
    })
  }

  const hasDdd = campaign.posts.some((p) =>
    /drink|drive|nye|new\s*year|impaired/i.test(
      `${p.topic} ${p.headline} ${p.message}`
    )
  )
  if (!hasDdd) {
    const target = campaign.posts[Math.min(1, campaign.posts.length - 1)]
    log({ step: "replace_ddd", postId: target.id, headline: target.headline })
    batch = jsonOrThrow(
      "replace",
      vercelApi("/api/admin/weekly-campaigns/replace-post", [
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: target.id,
          instructions:
            "Replace with Don't Drink and Drive / New Year's Eve impaired driving prevention. Festive NYE tone, educational, agency-ready.",
          keepTopic: false,
        }),
      ])
    ).batch
    campaign = campaignFrom(batch, campaign.id)
  }

  log({ step: "add_two_posts" })
  batch = jsonOrThrow(
    "add_posts",
    vercelApi("/api/admin/weekly-campaigns/add-post", [
      "-X",
      "POST",
      "-H",
      "Content-Type: application/json",
      "--data-binary",
      JSON.stringify({
        batchId: batch.id,
        campaignId: campaign.id,
        mode: "topics",
        topics: [
          "Carbon monoxide detectors during winter holidays",
          "Ice and sidewalk slip prevention after holiday weather",
        ],
        count: 2,
      }),
    ])
  ).batch
  campaign = campaignFrom(batch, campaign.id)
  log({
    step: "posts_after_add",
    count: campaign.posts.length,
    topics: campaign.posts.map((p) => p.topic || p.headline),
  })

  // Also exercise NL instruction add path
  log({ step: "nl_add_instruction" })
  const nlAdd = jsonOrThrow(
    "nl_add",
    vercelApi("/api/admin/weekly-campaigns/edit", [
      "-X",
      "POST",
      "-H",
      "Content-Type: application/json",
      "--data-binary",
      JSON.stringify({
        batchId: batch.id,
        campaignId: campaign.id,
        instruction:
          "Add one short festive post about leaving porch lights on for package delivery visibility. Concise educational agency tone.",
      }),
    ])
  )
  batch = nlAdd.batch
  campaign = campaignFrom(batch, campaign.id)
  log({
    step: "nl_add_done",
    count: campaign.posts.length,
    summary: nlAdd.summary || null,
  })

  if (campaign.posts.length > 3) {
    const del = campaign.posts[campaign.posts.length - 1]
    log({ step: "delete_post", postId: del.id, headline: del.headline })
    batch = jsonOrThrow(
      "delete",
      vercelApi("/api/admin/weekly-campaigns/delete-post", [
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: del.id,
        }),
      ])
    ).batch
    campaign = campaignFrom(batch, campaign.id)
  }

  // Cap renders to control cost: generate up to 5 posts
  const renderIds = campaign.posts.slice(0, 5).map((p) => p.id)
  for (let i = 0; i < renderIds.length + 2; i++) {
    const pending = campaign.posts.filter(
      (p) =>
        renderIds.includes(p.id) &&
        (p.status === "planned" || p.status === "failed" || !p.imageUrl)
    )
    if (!pending.length) break
    log({
      step: "render_next",
      remaining: pending.length,
      next: pending[0].headline,
      status: pending[0].status,
    })
    const rendered = jsonOrThrow(
      "render",
      vercelApi("/api/admin/weekly-campaigns/render", [
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        JSON.stringify({ batchId: batch.id, campaignId: campaign.id }),
      ])
    )
    batch = rendered.batch
    campaign = campaignFrom(batch, campaign.id)
    log({
      step: "render_progress",
      done: campaign.posts.filter((p) => p.imageUrl).length,
      total: campaign.posts.length,
      failed: campaign.posts.filter((p) => p.status === "failed").length,
    })
  }

  for (const p of campaign.posts.filter((x) => x.status === "failed")) {
    log({ step: "retry", postId: p.id, headline: p.headline })
    batch = jsonOrThrow(
      "retry",
      vercelApi("/api/admin/weekly-campaigns/retry", [
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: p.id,
        }),
      ])
    ).batch
    campaign = campaignFrom(batch, campaign.id)
  }

  const regenTarget = campaign.posts.find((p) => p.imageUrl)
  if (regenTarget) {
    log({
      step: "regenerate_festive",
      postId: regenTarget.id,
      headline: regenTarget.headline,
    })
    batch = jsonOrThrow(
      "regen",
      vercelApi("/api/admin/weekly-campaigns/render", [
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: regenTarget.id,
          revisionInstructions: "Make it more festive.",
        }),
      ])
    ).batch
    campaign = campaignFrom(batch, campaign.id)
  }

  const graphicMeta = []
  for (const p of campaign.posts) {
    if (!p.imageUrl) continue
    const file = join(
      OUT_DIR,
      `${p.id.slice(0, 8)}-${(p.topic || p.headline || "post")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 40)}.png`
    )
    const dl = downloadUrl(p.imageUrl, file)
    graphicMeta.push({
      postId: p.id,
      headline: p.headline,
      topic: p.topic,
      caption: p.caption,
      message: p.message,
      logoPlacement: p.logoPlacement || null,
      logoComposited: p.logoComposited || false,
      imageUrl: p.imageUrl,
      localPath: file,
      downloadStatus: dl.status,
      bytes: dl.bytes,
      urlHost: (() => {
        try {
          return new URL(p.imageUrl).host
        } catch {
          return null
        }
      })(),
    })
  }

  writeFileSync(
    join(OUT_DIR, "campaign-snapshot.json"),
    JSON.stringify(
      {
        batchId: batch.id,
        campaignId: campaign.id,
        title: campaign.title,
        theme: campaign.theme,
        status: campaign.status,
        posts: campaign.posts,
        graphics: graphicMeta,
      },
      null,
      2
    )
  )

  log({
    step: "graphics_saved",
    outDir: OUT_DIR,
    count: graphicMeta.length,
    captions: campaign.posts.map((p) => p.caption).filter(Boolean),
    hosts: [...new Set(graphicMeta.map((g) => g.urlHost).filter(Boolean))],
  })

  // Only approve if at least one graphic ready (publish gate may require all)
  const readyCount = campaign.posts.filter((p) => p.imageUrl && p.status === "ready").length
  log({ step: "publish_attempt", readyCount, total: campaign.posts.length })
  try {
    const published = jsonOrThrow(
      "publish",
      vercelApi("/api/admin/weekly-campaigns/decide", [
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          decision: "approve",
        }),
      ])
    )
    batch = published.batch || batch
    campaign = campaignFrom(batch, campaign.id)
    log({
      step: "publish_done",
      status: campaign.status,
      articleId: campaign.publishedArticleId || null,
      outDir: OUT_DIR,
      ok: true,
    })
  } catch (err) {
    // Render remaining posts if gate blocked, then retry once
    log({ step: "publish_blocked", error: String(err.message || err).slice(0, 300) })
    for (let i = 0; i < 8; i++) {
      const pending = campaign.posts.filter(
        (p) => p.status === "planned" || (!p.imageUrl && p.status !== "failed")
      )
      if (!pending.length) break
      log({ step: "render_remaining", next: pending[0].headline })
      const rendered = jsonOrThrow(
        "render_remaining",
        vercelApi("/api/admin/weekly-campaigns/render", [
          "-X",
          "POST",
          "-H",
          "Content-Type: application/json",
          "--data-binary",
          JSON.stringify({ batchId: batch.id, campaignId: campaign.id }),
        ])
      )
      batch = rendered.batch
      campaign = campaignFrom(batch, campaign.id)
    }
    const published2 = jsonOrThrow(
      "publish_retry",
      vercelApi("/api/admin/weekly-campaigns/decide", [
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          decision: "approve",
        }),
      ])
    )
    batch = published2.batch || batch
    campaign = campaignFrom(batch, campaign.id)
    log({
      step: "publish_done",
      status: campaign.status,
      articleId: campaign.publishedArticleId || null,
      outDir: OUT_DIR,
      ok: true,
    })
  }
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: String(err.message || err) }))
  process.exit(1)
})
