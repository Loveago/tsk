import { redirect } from "next/navigation";
import { getRequestBranding } from "@/lib/whitelabel";
import { getCurrentUser } from "@/lib/auth";

export default async function DashboardIndexPage() {
  const [brand, user] = await Promise.all([getRequestBranding(), getCurrentUser()]);
  if (brand.isAffiliatePortal || Boolean(user?.referredById)) {
    redirect("/dashboard/buy-now");
  }
  redirect("/dashboard/send");
}
