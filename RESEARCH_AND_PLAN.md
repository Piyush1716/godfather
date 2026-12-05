# IndiaMART BuyLead Auto-Picker: Research & Build Plan

Researched 5 Dec 2026. Sources: IndiaMART's terms and help pages, the websites and Chrome Web Store listings of every competitor I could find, and the source code of 3 open-source bots on GitHub. Vendor claims are marked as claims. Anything not yet tested on a real account is marked **unverified**.

---

## 1. How IndiaMART BuyLeads work

From IndiaMART's own help pages:

| Fact | Why it matters for the bot |
|---|---|
| A BuyLead is **shared, not exclusive**. It expires once **6 suppliers** have bought it, or on the **3rd day**, or when the buyer closes it. | The race is to be in the **first 6**, not to be first. A cycle of seconds to tens of seconds is probably enough; the "0.12 s" claims are marketing. Phase 1 measures this. |
| You see the lead details **before** buying. Clicking **"Contact Buyer Now"** reveals the contact and uses up **1 credit**. | Filtering happens before any money is spent, so matching quality decides how many credits get wasted. |
| Credits arrive weekly (plus a daily bonus) and refill on **Sunday**. Extra packages need a GST number. | Spend has to be paced across the week, not just per day. |
| IndiaMART shows you leads **based on what you bought before**. | Buying wrong leads makes your future feed worse. The bot must be strict, and when unsure it must skip. |
| The page has two tabs, **Recent** and **Relevant**, plus filters for category, location and date. | Decide which tab or tabs the bot watches. |
| IndiaMART already sends new-lead alerts by **email, SMS and app push**. | No competitor uses these as a fast trigger (see gaps). |
| The CRM key / Pull API covers **enquiries only, not BuyLeads**. It is limited to 5 calls a minute or a 15-minute block. | There is **no official BuyLead API**, so every tool works through the seller-panel web page. |

### What IndiaMART's terms say (m.indiamart.com/terms-of-use.html, updated 20 Feb 2026)
- **§VI Copyright:** systematic retrieval of IndiaMART content "whether through robots, spiders, automatic devices or manual processes" is prohibited without written permission.
- **§VIII Termination:** IndiaMART can suspend for breach of the agreement. Terminated users may not re-register, and **fees are not refunded**.
- **§IX:** IndiaMART may suspend any account "at any time without any prior notification".
- **§XIX CRM limitation (b):** you must not do anything that could "overload" their systems.

**In plain words:** auto-buying is against the terms and is not protected. A ban costs you your paid IndiaMART subscription. Every competitor accepts this risk and moves it onto the user in its own terms (for example, LeadSniper: "We make no claim that automated usage is undetectable or risk-free"; IndiaLeadPro §17: "you bear 100% of the responsibility"). I found **no public reports of bans**. That is weak evidence either way. A competitor's code (LeadSync) watches for IndiaMART messages like *"unusually high activity"*, *"reached the request limit"* and *"please wait 15 minutes"*. That shows IndiaMART **does rate-limit** the BuyLeads page.

**Your own experience (strongest evidence we have):**
- **One profile reloading every 3 s** → after a few days, **logged out for 15 minutes**. This matches the "please wait 15 minutes" text in LeadSync.
- **4 Chrome profiles, each reloading every 10 s, staggered** (one profile reloads every ~2–3 s overall) → no logout so far.
- So the limit appears to be **per login session (per browser profile)**, and **10 s per session is known safe**. This still needs confirming that all 4 profiles are logged in to the same IndiaMART account.

**Our stance:** this is your own account and your own credits. Keep the request rate close to a busy human, back off immediately on any rate-limit signal, and keep a kill switch. This lowers the risk but cannot remove it.

---

## 2. Competitor analysis

All of these launched in 2026. The market is **young and fragmented**: the biggest tool has about 320 users and none has meaningful reviews. Nobody has proven they are the best.

| Product | Type | Users (CWS) | Price | Filters | Detect / Buy | Alerts | Notes |
|---|---|---|---|---|---|---|---|
| **LeadSniper** (leadsniper.in) | Extension + licence server | 51 | ₹1,999 / device / mo, 7-day trial | **Categories** (product AND qty AND city AND value AND GST AND credit cost), optional + universal conditions, priorities | Reads page data, clicks Contact Buyer Now, reload on user interval + jitter | Webhook only | Best rule model. Rolling-window caps, per-lead credit ceiling, "refuses if unsure". |
| **LeadSnipe** (leadsnipe.cloud) | Extension | 9 | ₹5,000 + GST (store) / ₹7,000 + GST (site), conflicting | Keywords, blocked words, qty, price/unit, value, states/cities, lead age, buyer has mobile/GST | Scan every 20 s default (Safe/Medium/Danger), click | Sound, desktop, **Telegram**, **WhatsApp draft to buyer** | **Buy / Shortlist / Hide** outcome per lead. Auto-pauses when IndiaMART slows down. Most expensive. |
| **AutoSift** | Extension (+ Supabase login) | **320** (largest) | Free 2 h/day; PRO ₹999/mo or ₹9,990/yr | Keywords (10 free / 500 pro), qty, price, location, contact requirements, domestic/export | Click; hide/shortlist/buy | WhatsApp drafts, Telegram (yearly) | CSV export with rejection reasons. 12-hour run window that is locked for 30 days. Says "data never leaves your browser" but uses a backend. |
| **IndiaLeadPro** | **Cloud bot** + extension | n/a | ₹12k / 3 mo … ₹30k / yr, **no refunds** | Keywords +/-, location, qty | Claims 0.12 s capture, <1 s scan (vendor claim) | WhatsApp | Cloud mode needs your **IndiaMART session cookie** (account risk). Fake-looking testimonials. English law. |
| **Indiamart Lead Autoclick** (peoplesflow) | Extension | n/a | Free 5/day; ₹2,000 + GST/mo; ₹12,500 + GST/yr | Very rich: per-keyword qty/unit rules, value, category, locations, blocked locations, export countries, retail exclusion, negatives, verification | Click; variable refresh | Sound | "Captured leads" dashboard with buyer contacts and CSV/Excel export. Same developer as the Pharma edition. |
| Pharma Lead Autoclick | Extension | 36 | One-time per device | Pharma-specific, CSV import of terms | Click | n/a | Niche edition. |
| Binal tech auto Buyleads | Extension | 12 | Free 3 keywords; ₹5,000/mo premium | Keywords only | Click; refresh ≥ 3 s | n/a | Sends your phone number to its server before activation. |
| IndiaMART Lead Assistant | Extension | 16 | Needs SalesBot account | Keywords from SalesBot | Click | n/a | Add-on to a CRM. |
| SalesFlow | Extension | 9 | n/a | Keywords, location, qty, value, verification | Click | Desktop | Local dashboard with notes. |
| Lead Picker (Yiion) | Extension | 107 | n/a | Vague | n/a | n/a | Marketing-only listing. |
| Buy Leads Alert (scrappertool) | Extension | 29 | n/a | Category, location | **Alert only** | Telegram | |
| Indiamart Lead Notifier | Extension | 16 | In-app purchase | n/a | Alert only | **Phone push with buyer number** | |

### Open-source code (useful for learning how they work, not for copying)
| Repo | Approach | What I learned |
|---|---|---|
| `rnrahate/LeadSync` | MV3 extension | Patches the page's `fetch`/`XMLHttpRequest`/`WebSocket` in the **MAIN world** to read lead JSON passively. Uses DOM selectors such as `BuyLdC_cont`, `BLbp_card` and `id_BLCard`. Has a popup classifier for the purchase/confirm dialogs. **Rate-limit circuit breaker** on IndiaMART's warning texts. Lead fields: `uniqueQueryId`, `queryProductName`, `senderCity` and others. |
| `yogeshkp85-bit/aguatech-indiamart-autobuy` | Python + cookie, plain HTTP | The feed is `seller.indiamart.com/bltxn/?pref=relevant` with the leads embedded as JSON in `window.__BL_DATA__`. The JSON includes a `rateLimit {isActive, retryAfterSeconds}` block. Rich buyer fields: `ETO_OFR_ID`, `ETO_OFR_TITLE`, `ETO_OFR_QTY`, `ETO_OFR_APPROX_ORDER_VALUE`, `GLUSR_CITY/STATE`, `ETO_OFR_BUYER_IS_GST_VERF`, `..._IS_MOB_VERF`, `GLUSR_USR_MEMBERSINCE`, buyer **total requirements / unique calls / reply count**, `is_whatsapp_active`, `BLDATETIME`. Its "buy" endpoint (`/blapi/v1/consume`) looks **guessed**, so treat it as unverified. Its keyword match is a substring check, so "rent" also matches "cur*rent*". |
| `yogeshkp85-bit/Indiamartgoogleextension` | MV3 extension, DOM only | Scans every 2.5 s, full reload every 15 s, clicks with a mousedown/up/click sequence, then clicks "Send Reply" in the follow-up dialog. Pauses when the user moves the mouse. Matches on the **whole card text**, so it picks up "buyer also viewed" noise. |

### What every competitor has in common
1. **Chrome extension in your own logged-in session.** Only IndiaLeadPro also offers a cloud mode, and that needs your cookie.
2. **They buy by clicking the real "Contact Buyer Now" button.** Nobody has a verified purchase API.
3. **They detect new leads by reloading the page on a timer** (15–20 s typical). A few read the page's network data.
4. **The PC must stay on with Chrome open.**
5. Prices range from free (heavily limited) to ₹8,260/mo. Building our own costs nothing per month.

---

## 3. Gaps: what nobody does well

| # | Gap | What we'd do |
|---|---|---|
| G1 | **No proof before spending.** Only one hobby repo has a dry-run mode. | **Shadow mode:** run for days logging "would have bought X because Y" and see the hit/miss list before any credit is spent. |
| G2 | **Sloppy matching.** Substring matches ("rent" in "current"), matching on the whole card text, keyword-only rules. | Token/word-boundary matching on **title + quantity fields only**, negative words, and unit-aware quantity. A small test suite on real lead samples. |
| G3 | **Buyer-quality data unused.** The feed includes buyer reply rate, calls received, member-since, past requirements and GST/mobile verification. Only one hobby repo uses any of it. | A **buyer score** used as a gate or for ordering, e.g. skip buyers who never reply or "tyre-kickers" with 40 open requirements. |
| G4 | **No weekly credit pacing.** Everyone has a daily cap only; credits refill weekly. | Budget = credits left ÷ days to Sunday, with a reserve for high-priority products. |
| G5 | **Detection by full page reload** is slow, heavy and looks robotic. | Read the data the page already loads (intercept), and refresh with the page's own refresh control or a light same-origin fetch of the same feed. Adaptive: faster at peak hours, slower at night, **instant back-off** on `rateLimit` or warning text. |
| G6 | **Silent failure.** Logged out, page changed, credits finished, or the PC went to sleep, and you don't find out. | **Heartbeat alerts to Telegram:** "no leads seen for 10 min", "logged out", "selector not found", "credits low". |
| G7 | **Slow follow-up after buying.** First responder wins the deal. Only LeadSnipe drafts a WhatsApp message. | Telegram message the moment a lead is bought: product, qty, city, **buyer name and number**, and one-tap Call / WhatsApp links with a prefilled quote message. |
| G8 | **No learning loop.** Nobody records which bought leads turned into orders. | A 1-click "won / no answer / junk" mark per lead, with a weekly report by product/city. Tune the rules from it. |
| G9 | **Not using IndiaMART's own instant alerts.** IndiaMART pushes new leads by email/SMS/app. | *Experiment:* see whether the alert email reaches you before the feed shows the lead. If it does, use it as a trigger to refresh immediately. Phase 3, only if the data says it's worth it. |

---

## 4. Architecture decision

**Chrome MV3 extension, running only in your own logged-in Chrome, with no server of ours.** Telegram is called directly from the extension.

Why:
- It is the only approach that needs **no password or cookie handover**: it uses your normal session the way you do.
- No server means nothing to host, nothing to pay for, and no lead data leaving your PC (except Telegram alerts, if you enable them).
- It is personal use: one account, so no licensing, payments or login of our own.

Rejected:
- **Python/cookie HTTP bot**: the session cookie expires, it is easier to detect (different fingerprint), and the purchase endpoint is unknown.
- **Cloud bot**: needs your cookie on a server, which is the biggest account risk, and costs money.
- **Headless browser**: more moving parts and still needs a machine running.

```
seller.indiamart.com/bltxn/  (your logged-in tab)
 ├─ page-hook.js   (MAIN world)  reads the lead JSON the page already loads (__BL_DATA__ / XHR)
 ├─ content.js     (ISOLATED)    match → decide → click "Contact Buyer Now" → handle dialogs → read contact
 └─ background.js  (service worker) schedule refresh, caps/budget, log, Telegram alerts, heartbeat
storage: chrome.storage.local  (rules, seen-ids, purchase log)
ui:      options.html (rules + log + stats), popup (on/off, today's counts, kill switch)
```

The decision engine is a **pure function** `decide(lead, rules, state) → {action: buy|shortlist|skip, reason}`. It is fully unit-testable on saved lead samples with `node --test`.

---

## 5. Build plan

### Phase 0: Recon on your real account (1–2 days, **you + me**, no code)
This phase can't be skipped: I can't log in to your account, and IndiaMART's page details are unverified.
1. In Chrome, open the BuyLeads page, then press F12 and go to the **Network** tab. Click refresh/reload. Click **Contact Buyer Now** on one lead you would buy anyway.
2. Right-click the Network tab, choose **"Save all as HAR (sanitized)"**, and send me the file. Sanitized means the cookies are stripped. **Never share the unsanitized one.**
3. Save the page itself too (Ctrl+S, "Webpage, HTML only").
4. Write down your **requirements**: products and keywords, words to avoid, cities/states, minimum qty / order value, credits per week, working hours.

What I'll confirm from these:
- Where the lead list comes from: `__BL_DATA__` in the HTML, an XHR, or a WebSocket.
- The exact lead fields and the ID field.
- What clicking Contact Buyer Now does: the dialogs that follow and the request it sends.
- What a rate-limit or logged-out response looks like.

### Phase 1: Watcher + Telegram alerts (no buying)
- **1a, one profile:** refresh every **10 s** (the rate you've proven safe). Read leads, dedupe by lead ID, run `decide()`, send a Telegram alert for each match.
- **1b, several profiles:** the same extension in each of your 4 profiles, each given a slot (0 / 2.5 / 5 / 7.5 s) and timed by the PC clock, so they stay staggered without talking to each other. A tiny local relay script on your PC receives matches from all profiles and **sends each lead to Telegram only once**. Without the relay, you'd get 4 alerts per lead.
- Extension reads leads, dedupes them by ID, and runs `decide()`.
- Logs every lead with its decision and reason. Telegram alert on each match ("would buy").
- Measures: how often new leads appear, and **how long a matching lead stays available** (how fast it reaches 6 buyers). These numbers set the refresh speed we actually need.
- Run for 3–7 days and tune the rules until the "would buy" list is the list you would have picked by hand.
- **Done when:** 0 wrong-product matches over 2 days, and you agree with the list.

**Found in IndiaMART's page code (5 Dec):**
- **How the page gets its leads:** the live page usually loads its list **after opening**, from `seller.indiamart.com/blreact/` (`getBLDisplayData`, `getMoreLeadsData`, …). Only some page loads include `window.__BL_DATA__` in the HTML itself.
- **Live push of new leads:** the page has a real-time connection (`wss://imchat.indiamart.com/ws`, XMPP, shared with the page through `BroadcastChannel("WebSocketChannel")`). On the **Recent** tab, new leads arrive through it and are added to the top of the list (`displayListingDataRealTime`), with no reload.
- **Plan change:** the watcher captures all three sources and logs which one delivered each lead ("Via" column). If pushes reliably bring every new lead, page reloads can drop from every 10 s to an occasional safety refresh. That makes it faster *and* far less likely to hit the rate limit. This is gap G9, in a better form than the email-alert idea.
- **Purchase URL (for Phase 2):** `/blreact/contactBuyNow`.

### Phase 2: Auto-buy with guards
- Click Contact Buyer Now on matches, handle the confirm dialogs, read the revealed contact, log the outcome (bought / sold out / failed).
- Guards, all **fail-closed** (missing or unclear data means don't buy):
  - daily cap
  - weekly credit budget (G4)
  - per-lead credit ceiling
  - minimum gap between buys
  - working hours
  - one purchase at a time
  - stop on any rate-limit or warning text
  - kill switch in the popup
- Instant Telegram alert with buyer details and Call/WhatsApp links (G7).
- **Done when:** buys match the shadow-mode list and caps are never exceeded.

### Phase 3: Speed + reliability
- Adaptive refresh (G5), sized from the Phase 1 data. Back-off on rate limits.
- Heartbeat / health alerts (G6).
- Keep the PC awake (`chrome.power`) while running.
- Optional: the email-trigger experiment (G9).

### Phase 4: Smarter (only if wanted)
- Buyer score (G3), outcome tracking and weekly report (G8), CSV export.

### Tech
- Plain JavaScript MV3 extension, **no build step, no framework, no dependencies**.
- `node --test` for the decision engine, using real lead samples from Phase 0 as fixtures.
- Telegram Bot API by plain `fetch`. You create a bot with @BotFather in 2 minutes.
- Load it as an "unpacked" extension. It stays private and never goes to the Chrome Web Store.

### Success measures
| Metric | Target |
|---|---|
| Wrong-product buys | 0 |
| Matching leads bought ÷ matching leads seen | > 80% (Phase 1 shows the baseline you get by hand) |
| Time from lead appearing to bought | Below the "time to sold out" measured in Phase 1 |
| Rate-limit / warning events | 0 per week |
| Silent downtime | Never longer than 10 min without an alert |

---

## 6. Risks

| Risk | Mitigation |
|---|---|
| IndiaMART suspends the account (ToS §VI/§VIII) | Human-like rate, use the page's own data instead of extra requests where possible, stop on any warning, daily caps, kill switch. **Cannot be made zero.** |
| Wrong buys waste credits and worsen your feed | Shadow mode first, strict matching, fail-closed, per-lead credit ceiling. |
| IndiaMART changes the page and the bot breaks | Selectors and field names live in one file. A health alert fires when no leads are parsed. |
| PC sleeps or Chrome closes | Keep-awake while running, heartbeat alert. |
| Buyer contact data stored on your PC | Stays in local Chrome storage only. Telegram alerts are opt-in. |

---

## 7. Sources
- IndiaMART: [Terms of use](https://m.indiamart.com/terms-of-use.html) · [Consume BuyLeads](https://help.indiamart.com/knowledge-base/how-to-consume-buyleads-in-indiamart) · [BuyLead expiry](https://help.indiamart.com/knowledge-base/buy-lead-expiry-on-seller-portal/) · [Purchase BuyLead](https://help.indiamart.com/knowledge-base/purchase-buylead) · [BuyLead check](https://help.indiamart.com/knowledge-base/buylead-check) · [Weekly BuyLeads](https://help.indiamart.com/knowledge-base/total-weekly-buyleads) · [CRM key](https://help.indiamart.com/knowledge-base/crm-key/) · [Pull API](https://help.indiamart.com/knowledge-base/lms-crm-integration-v2) · [PNS defaulter](https://help.indiamart.com/knowledge-base/pns-defaulter)
- Competitors: [LeadSniper](https://www.leadsniper.in/) · [LeadSnipe](https://leadsnipe.cloud/) · [AutoSift](https://autosift.aiautomationwithamit.in/) · [IndiaLeadPro](https://www.indialeadpro.com/) · [Lead Autoclick](https://autoclick.peoplesflow.in/) · [CWS: LeadSnipe](https://chromewebstore.google.com/detail/leadsnipe-indiamart-buy-l/gmcbeahhdfgabalphndhcgfdclfnbejb) · [CWS: Binal tech](https://chromewebstore.google.com/detail/indiamart-auto-buyleads-p/oodgobpbfghlhppifkdagmhbdjggcano) · [CWS: Lead Picker](https://chromewebstore.google.com/detail/indiamart-lead-picker-%E2%80%93-a/hcfiebeeafdnffpfhfjeoppjhighcnfd) · [CWS: Buy Leads Alert](https://chromewebstore.google.com/detail/indiamart-buy-leads-alert/gkdpdnakohfdgmjemddakanibjoacepn) · [CWS: Pharma Autoclick](https://chromewebstore.google.com/detail/indiamart-pharma-lead-aut/fcadpagghlnmailipieeajkfkjbckfdi) · [CWS search "indiamart"](https://chromewebstore.google.com/search/indiamart)
- Open source: [LeadSync](https://github.com/rnrahate/LeadSync) · [aguatech-indiamart-autobuy](https://github.com/yogeshkp85-bit/aguatech-indiamart-autobuy) · [Indiamartgoogleextension](https://github.com/yogeshkp85-bit/Indiamartgoogleextension)
