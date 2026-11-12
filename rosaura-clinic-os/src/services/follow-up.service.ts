import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ServiceError } from "@/lib/errors";
import type { AppUser } from "@/lib/access";
import { canManageFollowUp } from "@/lib/access";
import { addDays, dayRange, todayJakarta, jakartaDateTime } from "@/lib/time";
import { writeAudit } from "@/services/audit";

export const followUpStatuses = ["PENDING", "BOOKED", "DONE", "CANCELLED"] as const;
export type FollowUpStatus = (typeof followUpStatuses)[number];

export const followUpFilters = ["late", "today", "next7days", "all"] as const;
export type FollowUpFilter = (typeof followUpFilters)[number];

export const FOLLOW_UP_PAGE_SIZE = 25;
const OPEN_STATUSES = ["PENDING", "BOOKED"] as const;
const OFFSET_DAYS = [7, 14, 30] as const;

const followUpInclude = {
  client: { select: { id: true, clientCode: true, fullName: true } },
  visit: { select: { id: true, visitedAt: true } },
  booking: { select: { id: true, bookingCode: true, status: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.FollowUpInclude;

export type FollowUpRecord = Prisma.FollowUpGetPayload<{ include: typeof followUpInclude }>;

function assertManager(user: AppUser) {
  if (!canManageFollowUp(user)) {
    throw new ServiceError("Anda tidak memiliki izin untuk mengelola jadwal kontrol.");
  }
}

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown, fallback: string): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ServiceError(parsed.error.issues[0]?.message ?? fallback);
  return parsed.data;
}

function requireEmployeeId(user: AppUser) {
  if (!user.employeeId) {
    throw new ServiceError("Akun Anda tidak terhubung ke data karyawan.");
  }
  return user.employeeId;
}

function resolveDueDate(dueDate: string, offsetDays: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return dueDate;
  const days = Number(offsetDays);
  if (offsetDays !== "" && Number.isInteger(days) && (OFFSET_DAYS as readonly number[]).includes(days)) {
    return addDays(todayJakarta(), days);
  }
  throw new ServiceError("Tanggal kontrol wajib diisi, atau pilih jangka waktu 1 minggu, 2 minggu, atau 1 bulan.");
}

function dueDateWhere(filter: FollowUpFilter): Prisma.FollowUpWhereInput {
  if (filter === "all") return {};
  const { start } = dayRange(todayJakarta());
  const open = { status: { in: [...OPEN_STATUSES] } };
  if (filter === "late") {
    return { ...open, dueDate: { lt: start } };
  }
  if (filter === "today") {
    const { end } = dayRange(todayJakarta());
    return { ...open, dueDate: { gte: start, lt: end } };
  }
  const weekEnd = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  return { ...open, dueDate: { gte: start, lt: weekEnd } };
}

const createSchema = z.object({
  clientId: z.string().trim().min(1, "Klien wajib dipilih"),
  visitId: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined)),
  dueDate: z.string().trim().optional().default(""),
  offsetDays: z.string().trim().optional().default(""),
  reason: z
    .string()
    .trim()
    .min(3, "Alasan kontrol minimal 3 karakter")
    .max(200, "Alasan kontrol terlalu panjang"),
  notes: z
    .string()
    .trim()
    .max(1000, "Catatan terlalu panjang")
    .optional()
    .transform((value) => value ?? ""),
});

export type CreateFollowUpInput = z.input<typeof createSchema>;

const updateStatusSchema = z.object({
  id: z.string().trim().min(1, "Jadwal kontrol tidak ditemukan"),
  status: z.enum(followUpStatuses, "Status jadwal kontrol tidak valid"),
});

export type UpdateFollowUpStatusInput = z.input<typeof updateStatusSchema>;

const listSchema = z.object({
  type: z.enum(followUpFilters).default("all"),
  page: z.number().int().positive().optional().default(1),
});

export async function createFollowUp(user: AppUser, input: CreateFollowUpInput) {
  assertManager(user);
  const data = parseOrThrow(createSchema, input, "Data tidak valid untuk jadwal kontrol.");
  const dueDay = resolveDueDate(data.dueDate, data.offsetDays);
  if (dueDay < todayJakarta()) {
    throw new ServiceError("Tanggal kontrol tidak boleh berada di masa lalu.");
  }
  const dueDate = jakartaDateTime(dueDay, "00:00");

  const client = await prisma.client.findUnique({ where: { id: data.clientId }, select: { id: true, clientCode: true } });
  if (!client) throw new ServiceError("Klien tidak ditemukan.");

  if (data.visitId) {
    const visit = await prisma.visit.findUnique({ where: { id: data.visitId }, select: { id: true, clientId: true } });
    if (!visit) throw new ServiceError("Kunjungan tidak ditemukan.");
    if (visit.clientId !== data.clientId) {
      throw new ServiceError("Kunjungan ini bukan milik klien yang dipilih.");
    }
  }

  const createdById = requireEmployeeId(user);

  return prisma.$transaction(async (tx) => {
    const followUp = await tx.followUp.create({
      data: {
        clientId: data.clientId,
        visitId: data.visitId,
        dueDate,
        reason: data.reason,
        notes: data.notes,
        createdById,
      },
      include: followUpInclude,
    });
    await writeAudit(
      tx,
      user.userId,
      "CREATE_FOLLOW_UP",
      "followUp",
      followUp.id,
      `Jadwal kontrol ${client.clientCode} pada ${dueDay}`,
    );
    return followUp;
  });
}

export async function updateFollowUpStatus(user: AppUser, input: UpdateFollowUpStatusInput) {
  assertManager(user);
  const data = parseOrThrow(updateStatusSchema, input, "Data tidak valid untuk pembaruan status jadwal kontrol.");

  return prisma.$transaction(async (tx) => {
    const followUp = await tx.followUp.findUnique({ where: { id: data.id } });
    if (!followUp) throw new ServiceError("Jadwal kontrol tidak ditemukan.");
    if (followUp.status === "DONE" || followUp.status === "CANCELLED") {
      throw new ServiceError("Jadwal kontrol yang sudah selesai atau dibatalkan tidak dapat diubah.");
    }
    if (followUp.status === data.status) return followUp;

    const allowed: Record<string, FollowUpStatus[]> = {
      PENDING: ["BOOKED", "DONE", "CANCELLED"],
      BOOKED: ["DONE", "CANCELLED"],
    };
    if (!allowed[followUp.status]?.includes(data.status)) {
      throw new ServiceError("Perubahan status jadwal kontrol tidak diizinkan.");
    }

    const updated = await tx.followUp.update({
      where: { id: followUp.id },
      data: { status: data.status },
      include: followUpInclude,
    });
    await writeAudit(
      tx,
      user.userId,
      "FOLLOW_UP_STATUS",
      "followUp",
      followUp.id,
      `${followUp.status} -> ${data.status}`,
    );
    return updated;
  });
}

export async function linkBooking(user: AppUser, followUpId: string, bookingId: string) {
  assertManager(user);
  const ids = parseOrThrow(
    z.object({
      followUpId: z.string().trim().min(1, "Jadwal kontrol tidak ditemukan"),
      bookingId: z.string().trim().min(1, "Booking tidak ditemukan"),
    }),
    { followUpId, bookingId },
    "Data kaitan booking tidak valid.",
  );

  return prisma.$transaction(async (tx) => {
    const followUp = await tx.followUp.findUnique({ where: { id: ids.followUpId } });
    if (!followUp) throw new ServiceError("Jadwal kontrol tidak ditemukan.");
    if (followUp.status === "DONE" || followUp.status === "CANCELLED") {
      throw new ServiceError("Jadwal kontrol yang sudah selesai atau dibatalkan tidak dapat dikaitkan.");
    }

    const booking = await tx.booking.findUnique({ where: { id: ids.bookingId }, select: { id: true, clientId: true, bookingCode: true } });
    if (!booking) throw new ServiceError("Booking tidak ditemukan.");
    if (booking.clientId !== followUp.clientId) {
      throw new ServiceError("Booking ini bukan milik klien pada jadwal kontrol.");
    }

    const updated = await tx.followUp.update({
      where: { id: followUp.id },
      data: { bookingId: booking.id, status: "BOOKED" },
      include: followUpInclude,
    });
    await writeAudit(
      tx,
      user.userId,
      "FOLLOW_UP_STATUS",
      "followUp",
      followUp.id,
      `Dikaitkan dengan booking ${booking.bookingCode}`,
    );
    return updated;
  });
}

export async function listFollowUps(user: AppUser, filter: { type?: FollowUpFilter; page?: number }) {
  assertManager(user);
  const data = parseOrThrow(listSchema, filter, "Filter jadwal kontrol tidak valid.");
  const where = dueDateWhere(data.type);
  const total = await prisma.followUp.count({ where });
  const pages = Math.max(1, Math.ceil(total / FOLLOW_UP_PAGE_SIZE));
  const page = Math.min(data.page, pages);
  const items = await prisma.followUp.findMany({
    where,
    include: followUpInclude,
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    skip: (page - 1) * FOLLOW_UP_PAGE_SIZE,
    take: FOLLOW_UP_PAGE_SIZE,
  });
  return { items, total, page, pages, pageSize: FOLLOW_UP_PAGE_SIZE, filter: data.type };
}

export async function listClientFollowUps(user: AppUser, clientId: string) {
  assertManager(user);
  if (!clientId.trim()) throw new ServiceError("Klien tidak ditemukan.");
  return prisma.followUp.findMany({
    where: { clientId },
    include: followUpInclude,
    orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
  });
}

export async function countFollowUpSummary(user: AppUser) {
  if (!canManageFollowUp(user)) return { dueToday: 0, overdue: 0 };
  const { start, end } = dayRange(todayJakarta());
  const open = { status: { in: [...OPEN_STATUSES] } };
  const [dueToday, overdue] = await Promise.all([
    prisma.followUp.count({ where: { ...open, dueDate: { gte: start, lt: end } } }),
    prisma.followUp.count({ where: { ...open, dueDate: { lt: start } } }),
  ]);
  return { dueToday, overdue };
}
