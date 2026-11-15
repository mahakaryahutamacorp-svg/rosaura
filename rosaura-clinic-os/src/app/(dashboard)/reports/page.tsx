import Link from "next/link";
import { redirect } from "next/navigation";
import { Flash } from "@/components/Flash";
import { canSeeReports, requireUser } from "@/lib/access";
import { ServiceError } from "@/lib/errors";
import { formatRupiah } from "@/lib/format";
import { fieldClass, labelClass, primaryButton, quietButton } from "@/lib/styles";
import { addDays, formatLongDate, todayJakarta } from "@/lib/time";
import { getPeriodReport, type PeriodReport } from "@/services/report.service";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string; from?: string; to?: string }>;
}) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  if (!canSeeReports(user)) redirect("/dashboard");

  const today = todayJakarta();
  let report: PeriodReport | null = null;
  let rangeError = "";
  try {
    report = await getPeriodReport(user, { from: params.from, to: params.to });
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error;
    rangeError = error.message;
  }

  const from = report?.from ?? params.from ?? `${today.slice(0, 8)}01`;
  const to = report?.to ?? params.to ?? today;
  const presets = [
    { label: "Hari ini", from: today, to: today },
    { label: "7 hari", from: addDays(today, -6), to: today },
    { label: "Bulan ini", from: `${today.slice(0, 8)}01`, to: today },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs tracking-[0.18em] text-muted uppercase">Periode</p>
        <h1 className="font-display text-4xl">Laporan</h1>
        <p className="mt-1 text-sm text-muted">
          {report
            ? `${formatLongDate(report.from)} – ${formatLongDate(report.to)} · ${report.days} hari`
            : "Pilih rentang tanggal yang valid."}
        </p>
      </div>
      <Flash error={params.error || rangeError} notice={params.notice} />

      <form method="get" className="no-print flex flex-wrap items-end gap-3">
        <label className="w-full sm:w-44">
          <span className={labelClass}>Dari</span>
          <input className={fieldClass} type="date" name="from" defaultValue={from} required />
        </label>
        <label className="w-full sm:w-44">
          <span className={labelClass}>Sampai</span>
          <input className={fieldClass} type="date" name="to" defaultValue={to} required />
        </label>
        <button className={primaryButton} type="submit">
          Tampilkan
        </button>
      </form>

      <nav className="no-print flex flex-wrap gap-2" aria-label="Rentang cepat">
        {presets.map((preset) => {
          const active = from === preset.from && to === preset.to;
          return (
            <Link
              key={preset.label}
              href={`/reports?from=${preset.from}&to=${preset.to}`}
              className={`${quietButton} ${active ? "border-gold bg-champagne font-semibold" : ""}`}
            >
              {preset.label}
            </Link>
          );
        })}
      </nav>

      {report ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Metric label="Uang masuk" value={formatRupiah(report.cashIn)} hint="Pembayaran dalam rentang ini dikurangi pembalikan" />
            <Metric label="Tagihan terbit" value={formatRupiah(report.billed)} hint="Total tagihan yang dibuat dalam rentang ini" />
            <Metric label="Piutang tagihan ini" value={formatRupiah(report.periodReceivable)} hint="Sisa tagihan yang terbit dalam rentang dan belum lunas" />
            <Metric label="Piutang saat ini" value={formatRupiah(report.outstanding)} hint="Seluruh tagihan terbuka, tidak dibatasi tanggal" />
            <Metric label="Booking" value={String(report.bookings)} hint="Jadwal yang jatuh dalam rentang ini" />
            <Metric label="Tidak datang" value={String(report.noShow)} hint="Status tidak datang dalam rentang ini" />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="overflow-hidden rounded-3xl border border-line bg-paper">
              <div className="px-5 py-4">
                <h2 className="font-display text-2xl">Layanan terbanyak</h2>
                <p className="mt-1 text-xs text-brown">Dari baris layanan pada tagihan yang terbit dalam rentang ini.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-left text-sm">
                  <thead className="border-y border-line text-xs tracking-wide text-muted uppercase">
                    <tr>
                      <th className="px-5 py-3 font-medium">Layanan</th>
                      <th className="px-3 py-3 text-right font-medium">Jumlah</th>
                      <th className="px-5 py-3 text-right font-medium">Nilai</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.services.length === 0 ? (
                      <tr>
                        <td className="px-5 py-6 text-muted" colSpan={3}>
                          Belum ada layanan tertagih pada rentang ini.
                        </td>
                      </tr>
                    ) : (
                      report.services.map((service) => (
                        <tr key={service.name} className="border-b border-line/80 last:border-0">
                          <td className="px-5 py-3 font-medium">{service.name}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{service.quantity}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{formatRupiah(service.amount)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="overflow-hidden rounded-3xl border border-line bg-paper">
              <div className="px-5 py-4">
                <h2 className="font-display text-2xl">Stok minimum</h2>
                <p className="mt-1 text-xs text-brown">
                  Kondisi sekarang, {report.lowStockCount} produk pada atau di bawah batas.
                  {report.lowStockCount > report.lowStock.length ? ` Menampilkan ${report.lowStock.length} yang paling kurang.` : ""}
                </p>
              </div>
              <ul className="space-y-3 px-5 pb-5">
                {report.lowStock.length === 0 ? <li className="text-sm text-muted">Semua produk aktif di atas batas minimum.</li> : null}
                {report.lowStock.map((item) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-3 text-sm">
                    <Link className="font-medium" href="/inventory">
                      {item.name}
                    </Link>
                    <span className="shrink-0 tabular-nums text-brown">
                      {item.qty} / {item.min} {item.unit}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <article className="rounded-3xl border border-line bg-paper p-5">
      <p className="text-xs tracking-[0.14em] text-muted uppercase">{label}</p>
      <p className="font-display mt-2 text-3xl text-ink sm:text-4xl">{value}</p>
      <p className="mt-2 text-xs text-brown">{hint}</p>
    </article>
  );
}
