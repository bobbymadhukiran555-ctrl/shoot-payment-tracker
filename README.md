# Shoot & Payment Tracker

A project board for shoots and invoices. Board, ledger, and two year sheets, with the data saved to a **private GitHub repo** so it follows you between machines.

Live: https://bobbymadhukiran555-ctrl.github.io/shoot-payment-tracker/

## Views

- **Board** — four columns: *Shoot*, *Not Edited*, *Edited*, *Unpaid*. Drag a card to a stage column to set its edit status and mark it paid; drag to *Unpaid* to mark it unpaid. Dragging is a mouse/trackpad gesture; on a phone use the *Edit status* select in the Ledger or the chips on the card.
- **Ledger** — every shoot in a table with inline stage, payment, amount and receivable controls.
- **Delete** — the ✕ on any card, *Delete* on a ledger row, or the red button in the edit drawer. Undo sits in the banner for nine seconds after.
- **PIN lock** — Settings → *4-digit PIN*. The app asks for it on load; *Lock* in the header closes it again. Unlock lasts for the session.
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

Once a token is set the app syncs by itself: it writes after every change, and reads from GitHub whenever you return to the tab or come back online, so the phone and the laptop catch up without you pressing anything.

### Pairing a phone, without typing

Laptop → **Settings → Pair a phone** → scan the QR with the phone's camera. The link carries the repo and the token, so the phone opens already connected and starts syncing. Close the dialog once you have scanned: anyone who photographs that code gets your token.

Data lives in `shoot-payment-data/shoots.json` as plain JSON. Commit history is your version history.

**Limits worth knowing:** a card sits in exactly one board column — if it is unpaid it shows under *Unpaid* with its stage chip on the card, not in its stage column. Sync is last-write-wins by timestamp, so edit on one device at a time. The token sits in that browser's storage; forget it from Settings on a shared machine.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure, drawer, settings dialog |
| `styles.css` | All styling |
| `app.js` | State, filtering, board/ledger/sheet rendering, GitHub sync |
| `qr.js` | Small QR encoder (byte mode, ECC L, versions 1–10) used for pairing |

No build step, no dependencies. Edit and push; Pages serves what you push.
