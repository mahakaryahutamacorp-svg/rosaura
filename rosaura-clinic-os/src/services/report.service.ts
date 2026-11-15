import { z } from "zod";
import { prisma } from "@/lib/db";
import { ServiceError } from "@/lib/errors";
import { canSeeReports, type AppUser } from "@/lib/access";
import { jakartaDateTime, todayJakarta } from "@/lib/time";
import { cashInBetween, outstandingTotal } from "@/services/billing.service";

const MAX_DAYS = 366;
const SERVICE_LIMIT = 8;
const STOCK_LIMIT = 20;

const rangeSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal mulai tidak valid"),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal selesai tidak valid"),
});

export interface ReportServiceRow {
  name: string;
  quantity: number;
  amount: number;
}

export interface ReportStockRow {
  id: string;
  name: string;
  qty: number;
  min: number;
  unit: string;
}

export interface PeriodReport {
  from: string;
  to: string;
  days: number;
  cashIn: number;
  billed: number;
  periodReceivable: number;
  outstanding: number;
  bookings: number;
  noShow: number;
  services: ReportServiceRow[];
  lowStock: ReportStockRow[];
  lowStockCount: number;
}

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown, fallback: string): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ServiceError(parsed.error.issues[0]?.message ?? fallback);
  return parsed.data;
}

function resolveRange(from?: string, to?: string) {
  const today = todayJakarta();
  const endDay = to?.trim() ? to.trim() : today;
  const startDay = from?.trim() ? from.trim() : `${endDay.slice(0, 8)}01`;
  const range = parseOrThrow(rangeSchema, { from: startDay, to: endDay }, "Rentang tanggal tidak valid");
  if (range.from > range.to) throw new ServiceError("Tanggal mulai harus sebelum tanggal selesai");

  const start = jakartaDateTime(range.from, "00:00");
  const end = new Date(jakartaDateTime(range.to, "00:00").getTime() + 86_400_000);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  if (days > MAX_DAYS) throw new ServiceError("Rentang laporan paling lama 366 hari");
  return { from: range.from, to: range.to, start, end, days };
}

export async function getPeriodReport(
  user: AppUser,
  input: { from?: string; to?: string },
): Promise<PeriodReport> {
  if (!canSeeReports(user)) throw new ServiceError("Anda tidak memiliki izin untuk melihat laporan.");

  const range = resolveRange(input.from, input.to);
  const created = { gte: range.start, lt: range.end };

  const [cashIn, outstanding, invoices, serviceLines, bookings, noShow, products] = await Promise.all([
    cashInBetween(range.start, range.end),
    outstandingTotal(),
    prisma.invoice.findMany({
      where: { createdAt: created, status: { not: "VOID" } },
      select: {
        grandTotal: true,
        status: true,
        payments: { select: { amount: true, status: true, reversal: { select: { id: true } } } },
      },
    }),
    prisma.invoiceItem.findMany({
      where: { itemType: "SERVICE", invoice: { createdAt: created, status: { not: "VOID" } } },
      select: { descriptionSnapshot: true, quantity: true, unitPrice: true },
    }),
    prisma.booking.count({ where: { startAt: created } }),
    prisma.booking.count({ where: { startAt: created, status: "NO_SHOW" } }),
    prisma.product.findMany({
      where: { isActive: true },
      select: { id: true, name: true, qtyOnHand: true, minStock: true, unit: true },
      orderBy: { name: "asc" },
    }),
  ]);

  let billed = 0;
  let periodReceivable = 0;
  for (const invoice of invoices) {
    billed += invoice.grandTotal;
    if (invoice.status !== "OPEN") continue;
    const paid = invoice.payments
      .filter((payment) => payment.status === "SUCCESS" && !payment.reversal)
      .reduce((sum, payment) => sum + payment.amount, 0);
    periodReceivable += Math.max(invoice.grandTotal - paid, 0);
  }

  const byService = new Map<string, ReportServiceRow>();
  for (const line of serviceLines) {
    const name = line.descriptionSnapshot.trim() || "Layanan";
    const key = name.toLocaleLowerCase("id");
    const current = byService.get(key) ?? { name, quantity: 0, amount: 0 };
    current.quantity += line.quantity;
    current.amount += line.quantity * line.unitPrice;
    byService.set(key, current);
  }
  const services = [...byService.values()]
    .sort((left, right) => right.quantity - left.quantity || right.amount - left.amount || left.name.localeCompare(right.name, "id"))
    .slice(0, SERVICE_LIMIT);

  const low = products
    .filter((product) => product.qtyOnHand <= product.minStock)
    .map((product) => ({
      id: product.id,
      name: product.name,
      qty: product.qtyOnHand,
      min: product.minStock,
      unit: product.unit,
    }))
    .sort((left, right) => left.qty - left.min - (right.qty - right.min) || left.name.localeCompare(right.name, "id"));

  return {
    from: range.from,
    to: range.to,
    days: range.days,
    cashIn,
    billed,
    periodReceivable,
    outstanding,
    bookings,
    noShow,
    services,
    lowStock: low.slice(0, STOCK_LIMIT),
    lowStockCount: low.length,
  };
}
