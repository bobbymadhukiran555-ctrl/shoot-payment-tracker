# Shoot & Payment Tracker

A project board for shoots and invoices. Board, ledger, and two year sheets, with the data saved to a **private GitHub repo** so it follows you between machines.

Live: https://bobbymadhukiran555-ctrl.github.io/shoot-payment-tracker/

## Views

- **Board** — four columns: *Shoot*, *Not Edited*, *Edited*, *Unpaid*. Drag a card to a stage column to set its edit status and mark it paid; drag to *Unpaid* to mark it unpaid.
- **Ledger** — every shoot in a table with inline stage, payment, amount and receivable controls.
- **2026 / 2027** — the year sheets: S.No., payment status, days to pay, days from shoot fill themselves, plus a KPI strip and the two charts (payment donut, edit stage bars).

## Money rules

| Number | Means |
|---|---|
| **Billed** | Payment amount + amount to receive |
| **Paid** | Payment amount when paid, plus the receivable when settled |
| **Pending** | Billed − Paid |
| **Collected %** | Paid ÷ Billed |

Typing an amount to receive sets that shoot to *Not settled* and pushes its amount into Pending until you toggle it to Settled.

## Saving online

The app writes `shoots.json` to a private repo through the GitHub API. Set it up once per browser:

1. Create a fine-grained token at **github.com/settings/personal-access-tokens** → *Generate new token*.
2. Repository access: **Only select repositories** → `shoot-payment-data`.
3. Permissions → *Repository permissions* → **Contents: Read and write**. Nothing else.
4. Open the app → **Settings** → paste the token → **Save and sync**.

Then the pill in the header reads *Saved* with the time. No token means everything stays in that browser's storage, which is fine for a quick look but not a backup.

Data lives in `shoot-payment-data/shoots.json` as plain JSON. Commit history is your version history.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure, drawer, settings dialog |
| `styles.css` | All styling |
| `app.js` | State, filtering, board/ledger/sheet rendering, GitHub sync |

No build step, no dependencies. Edit and push; Pages serves what you push.
