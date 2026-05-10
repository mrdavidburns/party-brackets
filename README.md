# Party Brackets

Single-elimination bracket runner for house-party games (darts, pool, Jenga, cornhole, dominoes, …). Built for in-person LAN use: one host runs the laptop, everyone else opens its IP and signs up / clicks winners.

## Stack

- Next.js (App Router) + TypeScript
- Prisma + SQLite (file at `prisma/dev.db`)
- Tailwind CSS

## Setup

```bash
npm install
npx prisma migrate dev --name init
```

## Run

```bash
npm run dev
```

The dev script binds to `0.0.0.0:3000`. To find your LAN IP on macOS:

```bash
ipconfig getifaddr en0       # Wi-Fi
# or
ipconfig getifaddr en1       # Ethernet (varies)
```

Share `http://<your-ip>:3000` with the room. Make sure the laptop's firewall lets connections through on port 3000.

## Reset / backup

The whole DB is one SQLite file:

- **Wipe**: `rm prisma/dev.db prisma/dev.db-journal` then re-run `npx prisma migrate dev`.
- **Backup**: `cp prisma/dev.db prisma/dev.db.bak-$(date +%Y%m%d)`.

## Trust model

There is **no auth**. Anyone with the URL can sign up, generate brackets, and report match winners. This is intentional — it's a tool for in-person parties where everyone is in the same room. Don't expose the URL to the open internet.

## Test

```bash
npm test
```
