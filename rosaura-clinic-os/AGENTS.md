<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Rosaura Clinic OS: Agent Guide

Rosaura Clinic OS is the internal operations app for a beauty and skin clinic: bookings, clients, medical and skin records, clinical photos, billing and cashier, inventory, daily journal, doctors and employees, a customer-facing display, and an audit log.

## Language
- All user-facing text (labels, buttons, error messages, flash notices) is in Bahasa Indonesia. Keep it that way.
- Reply to the developer in the language they write in.

## Stack
- Next.js 16 App Router (see the Next.js block above: read `node_modules/next/dist/docs/` before using any Next.js API), React 19, TypeScript.
- Prisma 6. Local development uses SQLite (`prisma/dev.db`); production runs on Hostinger MySQL. `scripts/prepare-database.mjs` switches the Prisma provider at build time, so never hardcode `sqlite` or `mysql` behaviour in app code.
- Tailwind CSS 4, `lucide-react` icons, `zod` 4 for validation, `bcryptjs` for passwords, `jose` for session tokens.
- Import alias `@/` points to `src/`.

## Project layout
- `src/app/(auth)`: login page.
- `src/app/(dashboard)/<module>`: one folder per module (audit, billing, bookings, clients, dashboard, doctors, employees, inventory, journal, medical-records, services). Pages are server components.
- `src/app/actions/*.ts`: server actions (`"use server"`). Thin layer only.
- `src/services/*.service.ts`: all business logic and database access.
- `src/lib`: shared helpers. `access.ts` (auth and permissions), `db.ts` (Prisma client), `errors.ts` (`ServiceError`), `session*.ts`, `format.ts`, `time.ts`, `labels.ts`.
- `src/components/<module>`: UI components per module, plus shared ones at the root (`Flash`, `Pager`, `StatusBadge`, `ConfirmSubmitButton`).
- `prisma/schema.prisma`: data model. `prisma/seed.ts`: seed data.

## How code is written here
Follow the existing pattern exactly when adding a feature.

1. Service (`src/services/x.service.ts`):
   - Takes the current `AppUser` as the first argument.
   - Checks permission with a helper from `@/lib/access` first and throws `ServiceError` with an Indonesian message if not allowed.
   - Validates input with a `zod` schema (Indonesian error messages).
   - Uses `prisma` from `@/lib/db`. Use `prisma.$transaction` when writing to more than one table.
   - Calls `writeAudit` from `@/services/audit` for every create, update, or delete.
2. Server action (`src/app/actions/x.ts`):
   - Calls `requireUser()`, reads `FormData`, calls the service.
   - Catches `ServiceError` and redirects back with `?error=<message>`; rethrows anything else.
   - Calls `revalidatePath` for every affected page, then redirects with `?notice=<message>`.
3. Page: server component that calls `requireUser()` and the service, then renders components.

Never put Prisma queries directly in pages, components, or actions.

## Roles and permissions
Roles: `OWNER`, `FRONT_OFFICE`, `CLINICAL`, `WAREHOUSE`. `OWNER` can do everything.
- Always use the helpers in `src/lib/access.ts` (`can`, `canBill`, `canBook`, `canEditClinical`, `canSeeClinical`, `canSeeClientPhone`, `canAdjustStock`, `canManageDoctors`, and others). Do not invent role checks like `user.role === 'doctor'`; the user object has a `roles` array.
- If a new permission is needed, add a new helper to `access.ts` instead of inline checks.
- Check permissions in the service layer, not only in the UI.

## Patient data and privacy
This app holds medical records and client personal data.
- Never read, print, summarize, or copy the data files in the project root (`*_records.json`, `pasien-*.csv`, `rekam-medis-*.csv`, `produk-*.csv`, `*.jpg`) unless the developer explicitly asks. Never put real patient data in code, tests, seeds, or logs.
- Client phone numbers are visible to `OWNER` only (`canSeeClientPhone`). Keep it that way.
- Never read, print, or edit `.env`. Use `.env.example` to learn the variable names (`DATABASE_URL`, `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL`).
- Never weaken auth, session, or password hashing code without the developer asking.

## Database changes
- Edit `prisma/schema.prisma`, then run `npx prisma generate`. For local SQLite, `npx prisma db push` applies the change.
- Ask before any command that can drop or reset data (`prisma migrate reset`, `db push --force-reset`, deleting `dev.db`).
- Ask before touching `prisma/hostinger-import.sql`, `prisma/import-clinic.ts`, `prisma/replace-staff.ts`, or anything in `scripts/`; these affect production data.
- Money: keep amounts as integers in Rupiah. Use helpers in `src/lib/format.ts` to display them.

## Commands
- `npm run dev`: start the dev server at http://localhost:3000.
- `npm run lint`: run ESLint. Run it after every change.
- `npx tsc --noEmit`: type-check. Run it after every change.
- `npm run build`: production build (also switches the database provider; use only when asked).
- `npm run db:setup`: push schema and seed (local only).

## Working rules
- Read the relevant service, action, page, and `access.ts` before editing.
- Make small, focused changes that match the surrounding style. Do not reformat unrelated code.
- Do not add new dependencies without asking.
- After changes, run lint and type-check, fix any errors you introduced, and report what changed and which files.