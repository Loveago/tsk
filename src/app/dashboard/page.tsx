import { redirect } from "next/navigation";
import { getRequestBranding } from "@/lib/whitelabel";

export default async function DashboardIndexPage() {
  const brand = await getRequestBranding();
  if (brand.isAffiliatePortal) {
    redirect("/dashboard/buy-now");
  }
  redirect("/dashboard/send");
}
