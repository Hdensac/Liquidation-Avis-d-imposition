import { createClient } from "@/utils/supabase/server";
import SidebarClient from "./SidebarClient";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Administration fiscale – Tableau de bord ",
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const currentYear = new Date().getFullYear();

  const [
    { data: profile },
    { count: tfuPendingCount },
    { count: tpsPendingCount },
    { count: tfuOldActiveRolesCount },
    { count: tpsOldActiveRolesCount },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("role, fullname")
      .eq("id", user.id)
      .single(),
    supabase
      .from("liquidations")
      .select("*", { count: "exact", head: true })
      .eq("status", "EN_ATTENTE"),
    supabase
      .from("tps_liquidations")
      .select("*", { count: "exact", head: true })
      .eq("status", "EN_ATTENTE"),
    supabase
      .from("roles")
      .select("*", { count: "exact", head: true })
      .eq("status", "ACTIF")
      .lt("annee", currentYear),
    supabase
      .from("tps_roles")
      .select("*", { count: "exact", head: true })
      .eq("status", "ACTIF")
      .lt("annee", currentYear),
  ]);

  if (!profile?.role) {
    redirect("/unauthorized");
  }

  const userData = {
    email: user.email,
    name:
      profile?.fullname ||
      user.user_metadata?.full_name ||
      user.user_metadata?.fullname ||
      user.user_metadata?.name,
    avatarUrl: user.user_metadata?.avatar_url,
    role: profile?.role || null,
  };

  return (
    <SidebarClient
      user={userData}
      tfuPendingCount={tfuPendingCount || 0}
      tpsPendingCount={tpsPendingCount || 0}
      tfuOldActiveRolesCount={tfuOldActiveRolesCount || 0}
      tpsOldActiveRolesCount={tpsOldActiveRolesCount || 0}
      currentYear={currentYear}
    >
      {children}
    </SidebarClient>
  );
}