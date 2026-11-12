"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/access";
import { ServiceError } from "@/lib/errors";
import {
  createFollowUp,
  linkBooking,
  updateFollowUpStatus,
  type FollowUpStatus,
} from "@/services/follow-up.service";

const FOLLOW_UPS_PATH = "/follow-ups";
const AFFECTED_PATHS = [FOLLOW_UPS_PATH, "/clients", "/dashboard", "/bookings"];

function refreshFollowUpPages(clientId?: string) {
  for (const path of AFFECTED_PATHS) revalidatePath(path);
  if (clientId) revalidatePath(`/clients/${clientId}`);
}

function safeReturnTo(raw: string, fallback = FOLLOW_UPS_PATH) {
  const path = raw.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.includes("://")) {
    return fallback;
  }
  return path;
}

function withFlash(path: string, key: "notice" | "error", message: string) {
  const [pathname, search = ""] = path.split("?");
  const params = new URLSearchParams(search);
  params.delete("error");
  params.delete("notice");
  params.set(key, message);
  const text = params.toString();
  return text ? `${pathname}?${text}` : pathname;
}

function bounce(error: unknown, returnTo = FOLLOW_UPS_PATH): never {
  if (error instanceof ServiceError) {
    redirect(withFlash(safeReturnTo(returnTo), "error", error.message));
  }
  throw error;
}

function text(formData: FormData, key: string) {
  return String(formData.get(key) ?? "");
}

export async function createFollowUpAction(formData: FormData) {
  const returnTo = text(formData, "returnTo");
  try {
    const user = await requireUser();
    const followUp = await createFollowUp(user, {
      clientId: text(formData, "clientId"),
      visitId: text(formData, "visitId") || undefined,
      dueDate: text(formData, "dueDate"),
      offsetDays: text(formData, "offsetDays"),
      reason: text(formData, "reason"),
      notes: text(formData, "notes"),
    });
    refreshFollowUpPages(followUp.clientId);
  } catch (error) {
    bounce(error, returnTo);
  }
  redirect(withFlash(safeReturnTo(returnTo), "notice", "Jadwal kontrol berhasil dibuat."));
}

export async function updateFollowUpStatusAction(formData: FormData) {
  const returnTo = text(formData, "returnTo");
  try {
    const user = await requireUser();
    const followUp = await updateFollowUpStatus(user, {
      id: text(formData, "id"),
      status: text(formData, "status") as FollowUpStatus,
    });
    refreshFollowUpPages(followUp.clientId);
  } catch (error) {
    bounce(error, returnTo);
  }
  redirect(withFlash(safeReturnTo(returnTo), "notice", "Status jadwal kontrol diperbarui."));
}

export async function linkBookingAction(formData: FormData) {
  const returnTo = text(formData, "returnTo");
  try {
    const user = await requireUser();
    const followUp = await linkBooking(user, text(formData, "followUpId"), text(formData, "bookingId"));
    refreshFollowUpPages(followUp.clientId);
  } catch (error) {
    bounce(error, returnTo);
  }
  redirect(withFlash(safeReturnTo(returnTo), "notice", "Jadwal kontrol dikaitkan dengan booking."));
}
