import Link from "next/link";
import { redirect } from "next/navigation";
import { updateFollowUpStatusAction } from "@/app/actions/follow-ups";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { Flash } from "@/components/Flash";
import { Pager } from "@/components/Pager";
import { StatusBadge } from "@/components/StatusBadge";
import { canManageFollowUp, requireUser } from "@/lib/access";
import { dangerButton, quietButton } from "@/lib/styles";
import { dayKey, formatLongDate, todayJakarta } from "@/lib/time";
import {
  followUpFilters,
  listFollowUps,
  type FollowUpFilter,
  type FollowUpRecord,
} from "@/services/follow-up.service";

const FILTER_TABS: { key: FollowUpFilter; label: string }[] = [
  { key: "late", label: "Terlambat" },
  { key: "today", label: "Hari ini" },
  { key: "next7days", label: "7 hari" },
  { key: "all", label: "Semua" },
];

function parseFilter(value?: string): FollowUpFilter {
  return followUpFilters.includes(value as FollowUpFilter) ? (value as FollowUpFilter) : "all";
}

function isOpen(status: string) {
  return status === "PENDING" || status === "BOOKED";
}

export default async function FollowUpsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string; filter?: string; page?: string }>;
}) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  if (!canManageFollowUp(user)) redirect("/dashboard");

  const filter = parseFilter(params.filter);
  const requested = Number(params.page);
  const page = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : 1;
  const result = await listFollowUps(user, { type: filter, page });
  const returnTo = filter === "all" ? "/follow-ups" : `/follow-ups?filter=${filter}`;
  const today = todayJakarta();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl">Jadwal Kontrol</h1>
        <p className="text-sm text-muted">
          Pantau kontrol yang jatuh tempo, tandai selesai, atau buat booking untuk klien yang sudah dijadwalkan.
        </p>
      </div>
      <Flash error={params.error} notice={params.notice} />

      <nav className="flex flex-wrap gap-2" aria-label="Filter jadwal kontrol">
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.key;
          const href = tab.key === "all" ? "/follow-ups" : `/follow-ups?filter=${tab.key}`;
          return (
            <Link
              key={tab.key}
              href={href}
              className={`rounded-xl px-3 py-2 text-sm transition ${
                active ? "bg-champagne font-semibold text-ink" : "text-brown hover:bg-white/70"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <div className="overflow-hidden rounded-3xl border border-line bg-paper">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-line text-xs tracking-wide text-muted uppercase">
              <tr>
                <th className="px-5 py-3 font-medium">Kode</th>
                <th className="px-3 py-3 font-medium">Nama</th>
                <th className="px-3 py-3 font-medium">Alasan</th>
                <th className="px-3 py-3 font-medium">Tanggal kontrol</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {result.items.length === 0 ? (
                <tr>
                  <td className="px-5 py-6 text-muted" colSpan={6}>
                    Tidak ada jadwal kontrol pada filter ini.
                  </td>
                </tr>
              ) : null}
              {result.items.map((item) => (
                <FollowUpRow key={item.id} item={item} returnTo={returnTo} today={today} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Pager
        basePath="/follow-ups"
        page={result.page}
        pages={result.pages}
        total={result.total}
        params={filter === "all" ? {} : { filter }}
      />
    </div>
  );
}

function FollowUpRow({
  item,
  returnTo,
  today,
}: {
  item: FollowUpRecord;
  returnTo: string;
  today: string;
}) {
  const overdue = isOpen(item.status) && dayKey(item.dueDate) < today;

  return (
    <tr className="border-b border-line/80 last:border-0">
      <td className="px-5 py-3 text-muted">{item.client.clientCode}</td>
      <td className="px-3 py-3 font-medium capitalize">
        <Link href={`/clients/${item.client.id}`} className="hover:text-gold-deep">
          {item.client.fullName}
        </Link>
      </td>
      <td className="px-3 py-3">{item.reason}</td>
      <td className="px-3 py-3">
        <span className={overdue ? "text-[#8a3d36]" : ""}>{formatLongDate(item.dueDate)}</span>
        {overdue ? <span className="mt-0.5 block text-xs text-[#8a3d36]">Terlambat</span> : null}
      </td>
      <td className="px-3 py-3">
        <StatusBadge status={item.status} />
      </td>
      <td className="px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {isOpen(item.status) ? (
            <Link href="/bookings" className="text-sm text-gold-deep">
              Buat Booking
            </Link>
          ) : null}
          {item.booking ? (
            <Link href={`/bookings/${item.booking.id}`} className="text-sm text-gold-deep">
              Lihat Booking
            </Link>
          ) : null}
          {isOpen(item.status) ? (
            <>
              <form action={updateFollowUpStatusAction}>
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="status" value="DONE" />
                <input type="hidden" name="returnTo" value={returnTo} />
                <button className={quietButton} type="submit">
                  Selesai
                </button>
              </form>
              <form action={updateFollowUpStatusAction}>
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="status" value="CANCELLED" />
                <input type="hidden" name="returnTo" value={returnTo} />
                <ConfirmSubmitButton message="Batalkan jadwal kontrol ini?" className={dangerButton}>
                  Batal
                </ConfirmSubmitButton>
              </form>
            </>
          ) : null}
        </div>
      </td>
    </tr>
  );
}
