import type { Metadata } from "next";
import { CustomerDisplay } from "@/components/display/CustomerDisplay";
import { can, requireUser } from "@/lib/access";
import { getCustomerDisplay } from "@/services/display.service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Layar pelanggan · Rosaura",
};

export default async function DisplayPage() {
  const [user, initial] = await Promise.all([requireUser(), getCustomerDisplay()]);
  return <CustomerDisplay initial={initial} canEditPromos={can(user, ["FRONT_OFFICE"])} />;
}
