import { AppLayout } from "@/components/layout/AppLayout";
import { SecuritySettings } from "@/components/SecuritySettings";
import { useAuth } from "@/contexts/AuthContext";

// Every role can open this one (Settings is for admins only), so doctors, staff and patients can secure their account.
export default function SecurityPage() {
  const { user, tenant } = useAuth();
  const mustEnable =
    tenant?.security?.requireMfa &&
    !user?.totpEnabled &&
    ["doctor", "tenant_owner", "hospital_admin"].includes(user?.role ?? "");
  return (
    <AppLayout title="Security">
      {mustEnable && (
        <p className="border-2 border-black bg-[#FFF4D6] p-3 text-sm font-bold">
          Your organisation requires two-factor sign-in. Set up the authenticator app below to continue.
        </p>
      )}
      <SecuritySettings />
    </AppLayout>
  );
}
