# Access+ Admin

The admin panel behind [accessplus.com.br](https://accessplus.com.br): a catalog of scholarships, programs, olympiads, competitions and exchanges for **low-income Brazilian students** (high school, gap year and undergraduates).

The team uses it to find opportunities, check them against official sources, publish them, keep deadlines current and build the newsletter. Most of that work is done by the **Sentinel**, the panel's research assistant, and by a **daily automated pipeline** that only publishes what passes hard checks in code.

---

## Contents

1. [How it works](#how-it-works)
2. [Screens](#screens)
3. [Project structure](#project-structure)
4. [Running locally](#running-locally)
5. [Environment variables](#environment-variables)
6. [Database (Supabase)](#database-supabase)
7. [The Sentinel in detail](#the-sentinel-in-detail)
8. [Daily automation](#daily-automation)
9. [Tests](#tests)
10. [Deploying](#deploying)
11. [Troubleshooting](#troubleshooting)
12. [Contributing](#contributing)

---

## How it works

```
                ┌──────────────────────── every day, 06:00 Brasília (Vercel cron) ─────────────────────────┐
WordPress sites │  collect posts ──► keyword filter ──► catalog duplicate check ──► research ≤ 10 leads  │
Instagram (Mon) │  (no AI)            (no AI)              (no AI)                    with a free model   │
                └──────────────────────────────────────────────────────────────────────┬────────────────┘
                                                                                       ▼
                                                                         opportunity in "Revisar"
                                                                                       │
                ┌─────────────── every day, 06:37 New York (Claude scheduled task + MCP) ┴─────────────┐
                │  approve (only if every code check passes) · reject (with a reason) · leave for a human │
                └──────────────────────────────────────────────────────────────────────┬────────────────┘
                                                                                       ▼
                                                     "Aprovada" ──► link enrichment (Google, YouTube, Reddit)
                                                                ──► yearly deadline check (button)
```

**Principles**

- **Code checks before AI.** Filters, duplicate checks and deadline detection are plain code: free and predictable. The AI is used only where reading is needed.
- **Nothing is published on the AI's word alone.** Every fact needs a quote that appears *literally* on the official page. Approval requires an official link, an accepted cost (Gratuito / Bolsa / Totalmente Financiado), a level, and a future or rolling deadline (`mcp/reviewDecision.js`).
- **Everything is logged.** Every run, proposal and automatic decision appears in **Sentinel → Execuções**, with its sources and API usage.

**Off-target opportunities are deleted, not kept.** Discarding in the panel, a rejection in Claude's daily review, and the daily cleanup (anything marked *fora do público* that isn't published) all delete the row and keep only its title, link and reason in `discarded_opportunities`. Published opportunities are never deleted automatically.

**Who counts as our audience** (see `CLAUDE.md` in the parent folder): high school, gap year, or undergraduate students of any year; opportunities open to Brazilians (Brazilian national programs, or international ones that accept Brazilians); free, or with a scholarship or full funding. **Not** our audience: youth summits/forums/conferences, graduate or professional programs, programs limited to another country, paid programs without aid, and grants for organizations.

---

## Screens

| Menu | What it is for |
|---|---|
| **Visão geral** | Dashboard: catalog numbers and what needs attention |
| **Oportunidades** | The catalog: search, filter, open, edit, publish. "Gerenciar tags" edits the keyword vocabulary |
| **Em revisão** | Opportunities waiting for a human decision |
| **Sentinel** | *Revisar catálogo*: AI review of existing entries (field-by-field proposals) and the **yearly deadline check**. *Encontrar oportunidades*: collect sources, the Instagram account list, search a single URL, and *Resultados por fonte*. *Execuções*: history, failures and API usage of every run |
| **Submissões** | Opportunities sent by organizations through the public site |
| **Newsletter** | Build an issue from eligible opportunities and export Beehiiv-ready HTML |
| **Membros do time** | Who can sign in (Admin or Editor). Adding an e-mail is enough; the person signs in with Google |

An opportunity has three independent fields:

- `status`: the editorial flow (`Aprovada` = published, `Revisar` = waiting, `Rascunho` = hidden draft).
- `inscricoes`: whether applications are open (`Aberta` / `Encerrada`).
- `qualification_status`: the Sentinel's verdict on whether Brazilian students can take part.

---

## Project structure

```
api/                         Vercel serverless functions (Node). Only files NOT under a
                             folder starting with "_" become functions (Hobby plan: max 12)
  sentinel.js                Sentinel: research, validation, discovery, catalog review, deadline check
  cron/scrape-sources.js     Daily cron + panel actions: collect sites, research queue, enrich links
  _lib/                      Shared code (ignored by Vercel as functions because of the "_")
    scraperSources.js        Which sites are collected + the keyword filter word lists
    scraperFilters.js        Keyword filter (level, cost, nationality) — pure functions
    scraperFetch.js          WordPress REST / RSS fetching with retry
    catalogMatch.js          "Is this lead already in the catalog?" without AI
    deadlineCheck.js         Cheap yearly deadline check
    enrichment.js            Extra links (Serper, YouTube, Reddit) judged by the AI
    modelProvider.js         Which OpenAI-compatible API to call (NVIDIA by default)
    staleRecovery.js         Releases leads stuck in "pending"
  _tests/                    Tests for api/sentinel.js
mcp/                         MCP server: the Sentinel as tools for Claude (see mcp/README.md)
  reviewDecision.js          Hard checks for automatic approval
src/                         React panel (Vite)
  screens/                   One file per screen
  lib/                       Data access (Supabase), mapping, helpers
  components/                UI components (design system)
supabase/migrations/         Database schema, in order
.claude/skills/              Claude skill for preparing the newsletter
project/                     Design system source (tokens, components, guidelines)
research_sentinel_benchmark/ Frozen benchmark from Aug 2026 (reference only, not used by the app)
```

---

## Running locally

**Requirements:** Node 20+ and [Bun](https://bun.sh) (used for tests and installs).

```bash
bun install                 # install dependencies
cp .env.example .env        # then fill in the values (see below)
npm run dev                 # panel at http://localhost:5173
```

`npm run dev` also serves `/api/sentinel` and `/api/cron/scrape-sources` locally (see `vite.config.js`), so the Sentinel buttons work on your machine with the keys in `.env`. The daily **cron** only runs on Vercel.

To sign in locally, add `http://localhost:5173` to Supabase → Authentication → URL Configuration → Redirect URLs. Your e-mail must be in **Membros do time**.

---

## Environment variables

Set them in `.env` locally and in **Vercel → Settings → Environment Variables** for production. Redeploy after changing them on Vercel. `.env.example` has the full list with comments.

| Variable | Used by | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | panel, API, MCP | Public values |
| `SUPABASE_SERVICE_ROLE_KEY` | daily cron | Full database access, server only |
| `NVIDIA_API_KEY` | Sentinel, enrichment | Free key from build.nvidia.com |
| `SENTINEL_MODELS` | Sentinel | Models tried left to right. Today: `minimaxai/minimax-m3.1-flash,nvidia/nemotron-3-ultra-550b-a55b,stepfun-ai/step-5-preview` |
| `SENTINEL_BASE_URL`, `SENTINEL_API_KEY` | Sentinel | Optional: use another OpenAI-compatible provider instead of NVIDIA |
| `SENTINEL_MODEL_TIMEOUT_MS`, `SENTINEL_ADJACENT_PAGES`, `SENTINEL_SOURCE_CHAR_LIMIT` | Sentinel | Optional tuning |
| `APIFY_API_KEY` | Instagram collection | Costs Apify credits |
| `SERPER_API_KEY`, `YOUTUBE_API_KEY` | link enrichment | A missing key only disables that one search |
| `CRON_SECRET` | daily cron | **Required.** Without it the cron refuses to run |

---

## Database (Supabase)

The schema lives in `supabase/migrations/`, applied in filename order. To apply a new migration, paste it into **Supabase → SQL Editor** and run it. Migrations in this repo are written to be safe to run twice.

| Table | Contents |
|---|---|
| `opportunities` | The catalog |
| `opportunity_tags` | Keyword vocabulary |
| `opportunity_submissions` | Submissions from the public site |
| `sentinel_posts` | Every lead found (website post, Instagram post, manual URL) and what happened to it: `queued` → `pending` → `qualified` / `duplicate` / `rejected` / `failed` |
| `sentinel_research_runs` | One row per run (discovery, review, deadline check, Claude review…) with usage numbers. Only the 15 most recent are kept |
| `sentinel_research_proposals` | Field-by-field change proposals and automatic decisions, with evidence |
| `sentinel_instagram_accounts` | Instagram accounts to collect (on/off in the panel) |
| `newsletter_issues`, `newsletter_entries` | Newsletter drafts and published issues |
| `discarded_opportunities` | Title and link of every opportunity deleted as off-target, so collection never brings it back |

`admins` (the team allowlist) and `comments` were created directly in the Supabase dashboard and have no migration file yet.

Access is controlled by Row Level Security: the panel and the MCP server act **as the signed-in user** (Admin or Editor). Only the daily cron uses the service-role key.

---

## The Sentinel in detail

### 1. Discovery

- **Sources** (`api/_lib/scraperSources.js`): the WordPress sites *Opportunities for Youth*, *Opportunity Desk* and *OYAOP*, plus the Instagram accounts switched on in the panel (currently `opportunities_corners`, `gyn_global`).
- **Keyword filter** (`scraperFilters.js`), applied to website and Instagram posts alike. A post passes only with:
  - a **clear level signal**: high school, teen, ages 13–18, gap year, undergraduate, international students, ensino médio, graduação…;
  - a **cost signal**: free, scholarship, fully funded, grant…;
  - **no** graduate/professional terms, and **no** "only for citizens of X" restriction.

  "Youth" alone is not enough, because most youth summits are for ages 18–35.
- **Duplicate check before the AI** (`catalogMatch.js`): compares the post against every catalog title **and** every discarded one (`discarded_opportunities`), ignoring the edition year and reworded titles. This is why a discarded opportunity does not come back.
- **Caps**: at most 10 new leads per site per run, and at most 10 researched per day by the cron.

### 2. Research (one lead)

1. Reads the official page plus a few related pages (FAQ, rules, application). On `.br` sites it also tries Portuguese page names. Pages that don't exist (404) are skipped.
2. The AI writes a research brief. Any fact whose quote is not literally in a source is dropped.
3. Code detectors decide what they can without AI: deadline, rolling applications, "applications closed", geographic exclusion, graduate-only.
4. The result becomes an opportunity in **Revisar**, or the lead is rejected with the reason shown in the panel.

A page from a Brazilian organization (`.br`) counts as proof that Brazilians can take part, so national programs qualify without saying "Brasil".

### 3. AI models

The Sentinel talks to any OpenAI-compatible API; by default **NVIDIA's free endpoints**. Each call tries the models in `SENTINEL_MODELS` in order:

- A broken JSON answer is repaired (unescaped quotes, line breaks, missing closing brackets) and retried with the next model.
- A `429` (rate limit) waits 8 seconds and retries once.
- Every attempt (which model, success or failure, time, tokens) is saved and shown in the run log. The "Modelos" line on a run is the configured order, not necessarily who answered.

> ⚠️ **NVIDIA retires free models every few months.** After the end-of-life date the API answers **HTTP 410** and every call fails. `openai/gpt-oss-20b` (2026-11-18) and `z-ai/glm-5.2` (2026-08-21) were retired this way. The error now says *"modelo aposentado pela NVIDIA"*. Fix: test candidates (see [Troubleshooting](#troubleshooting)) and update `SENTINEL_MODELS` on Vercel.

### 4. Catalog review

In **Sentinel → Revisar catálogo**, select opportunities and click **Gerar propostas**. The Sentinel re-reads the official pages and proposes field-by-field corrections. You accept, edit or reject each field, either there or on the opportunity's page.

### 5. Yearly deadline check

**Sentinel → Revisar catálogo → Verificar prazos** checks up to 15 opportunities per click whose deadline has passed, is empty or is month-only, and that were not checked in the last 30 days:

- It loads only the official link plus one application page, and skips pages that haven't changed since the last check.
- A new deadline, rolling applications or "closed" found **by code with a literal quote** is applied automatically and logged.
- Only when the code finds nothing, the AI reads the sentences that contain dates (~2,500 characters). Its answer becomes a **pending proposal**.
- Dead links are listed in the report.

### 6. Link enrichment

When an opportunity is approved (in the panel, or by Claude's daily review), the system searches Google (Serper), YouTube and Reddit for extra material. The AI checks each result against the real page, and only high-confidence links are saved to `resources`. The **Enriquecer agora** button on an opportunity runs it on demand.

---

## Daily automation

| When | What | Where it runs |
|---|---|---|
| 06:00 Brasília (09:00 UTC) | Delete off-target unpublished opportunities, collect the websites (Instagram on Mondays), filter, dedupe, research ≤ 10 leads, enrich recently approved | Vercel cron → `GET /api/cron/scrape-sources` (`vercel.json`) |
| 06:37 New York | Review up to 15 items in *Revisar*: approve / reject / leave for a human, then send a report | Claude scheduled task, using the MCP tools `list_review_queue` and `decide_opportunity` |

The Claude task runs on the **team member's computer** where it was created (it uses the local MCP server). That computer must be on, with the Claude app open. If it isn't, that day's review is skipped. Change or pause it in Claude → Scheduled tasks.

Setting up the MCP server: see **`mcp/README.md`** (`npm run mcp:login`, then register `mcp/server.js` in Claude Desktop).

---

## Tests

```bash
bun test
```

Tests sit next to the code (`*.test.js` / `*.test.mjs`) and use real cases from production (named in each test) so a fix can't silently regress. Pure files can also run with plain Node, e.g. `node api/_lib/catalogMatch.test.mjs`.

Known failing tests, owned by the Sentinel author:

- `sentinel.test.js › usa a mesma etapa factual…`: the catalog review prompt now mentions `audience`.
- `sentinel.test.js › valida literalmente o alcance…`: a marketing-only sentence ("A global program inspiring young students") still qualifies.

---

## Deploying

- **Vercel** builds and deploys every push to `main` (`vite build` for the panel; `api/` becomes serverless functions with up to 300 s each).
- **Function limit:** on the Hobby plan a deployment can have at most 12 serverless functions, and Vercel turns **every file inside `api/`** into one. Put shared code and tests in folders starting with `_` (`api/_lib`, `api/_tests`); only real endpoints go directly in `api/`. Today there are 2: `api/sentinel.js` and `api/cron/scrape-sources.js`.
- `main` is **protected**: work on a branch and open a pull request.

  ```bash
  git checkout -b my-change
  # …edit, then:
  bun test
  git add -A && git commit -m "describe the change"
  git push -u origin my-change     # then "Compare & pull request" on GitHub
  ```
- After merging a PR that adds a migration, run it in Supabase **before** using the feature.
- After merging changes to `mcp/`, quit and reopen Claude Desktop so the MCP server reloads.

---

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `Todos os modelos falharam: … (410 …)` / *modelo aposentado pela NVIDIA* | NVIDIA retired the model | Test new models (below) and update `SENTINEL_MODELS` on Vercel, then redeploy |
| `… (429 …)` | Free-tier rate limit (~40 requests/min) | Wait a minute; the code already retries once |
| `… resposta vazia` / *gastou todo o limite de tokens raciocinando* | A "thinking" model used up its tokens | Put a faster model first in `SENTINEL_MODELS` |
| `A rota do scraper não está disponível neste servidor` | The `/api/cron/scrape-sources` function wasn't found (an old local dev server, or a failed deploy) | Restart `npm run dev`; on Vercel, check the latest deployment's logs |
| `violates check constraint "sentinel_research_runs_run_type_check"` | A migration wasn't applied | Run the newest file in `supabase/migrations/` |
| Cron doesn't run | `CRON_SECRET` missing on Vercel | Add it and redeploy |
| MCP tools fail with an auth error | Saved login expired | `npm run mcp:login` |
| Git: `Unable to create '.git/….lock': File exists` | A git command was interrupted (common when the repo is inside OneDrive) | Make sure no git is running, then delete that `.lock` file. Consider keeping the repo outside OneDrive |

**Testing which NVIDIA models work** (run from this folder; reads the key from `.env`):

```bash
for m in minimaxai/minimax-m3.1-flash nvidia/nemotron-3-ultra-550b-a55b stepfun-ai/step-5-preview; do
  echo "=== $m"
  SENTINEL_MODELS=$m SENTINEL_MODEL_TIMEOUT_MS=20000 node --env-file=.env -e "
    import('./api/sentinel.js').then(async (s) => {
      const t = Date.now();
      const r = await s.callStructuredModel('Responda somente com JSON cru.', 'Devolva {\"ok\": true}', { maxTokens: 300 });
      console.log('OK em', Date.now() - t, 'ms:', JSON.stringify(r.parsed));
    }).catch((e) => console.log('FALHOU:', e.message.slice(0, 150)));"
done
```

---

## Contributing

- Keep the code checks strict and the AI's role narrow: if a rule can be written as code, write it as code and add a test with the real case that motivated it.
- Catalog content is written in **Portuguese**. Keep proper names and URLs as they are.
- Never commit `.env`, `client_secret.json` or keys. Variables starting with `NEXT_PUBLIC_`/`VITE_` are visible in the browser.
- Comments explain **why** (often with the real case and date). Keep that habit; it is how this codebase stays understandable.
