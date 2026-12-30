import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle, Pin, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Field, inputCls } from "@/components/forms/WizardModal";
import { AppLayout } from "@/components/layout/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { announcementsAPI, type Announcement } from "@/services/api";

const AUDIENCE = { staff: "All staff", patients: "Patients", everyone: "Staff and patients", roles: "Chosen roles" } as const;
const ROLES = ["hospital_admin", "doctor", "nurse", "receptionist", "pharmacist", "lab_technician", "billing_executive", "staff"];
const EMPTY = {
  title: "",
  content: "",
  category: "general",
  audience: "staff" as Announcement["audience"],
  roles: [] as string[],
  pinned: false,
  acknowledgementRequired: false,
  expiryDate: "",
};
const nice = (r: string) => r.replace(/_/g, " ");

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const admin = ["tenant_owner", "hospital_admin", "super_admin"].includes(user?.role ?? "");
  const qc = useQueryClient();
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ["announcements"], queryFn: announcementsAPI.list });
  const refresh = () => qc.invalidateQueries({ queryKey: ["announcements"] });
  const onError = (e: Error) => toast.error(e.message);

  // Opening the page counts as reading, except for posts that ask for an explicit confirmation.
  useEffect(() => {
    const unread = (data ?? []).filter((a) => !a.read && !a.acknowledgementRequired);
    if (unread.length) Promise.all(unread.map((a) => announcementsAPI.read(a._id))).then(refresh, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const create = useMutation({
    mutationFn: () => announcementsAPI.create(form!),
    onSuccess: () => {
      toast.success("Announcement posted");
      setForm(null);
      refresh();
    },
    onError,
  });
  const ack = useMutation({ mutationFn: (id: string) => announcementsAPI.read(id, true), onSuccess: refresh, onError });
  const remove = useMutation({
    mutationFn: announcementsAPI.remove,
    onSuccess: () => {
      toast.success("Moved to trash");
      refresh();
    },
    onError,
  });
  const set = (p: Partial<typeof EMPTY>) => setForm((f) => (f ? { ...f, ...p } : f));

  return (
    <AppLayout title="Announcements">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">
          {admin ? "Tell your team or your patients something. They get it in their notifications too." : "News from your clinic."}
        </p>
        {admin && (
          <Button onClick={() => setForm(EMPTY)}>
            <Plus className="mr-1 h-4 w-4" /> New announcement
          </Button>
        )}
      </div>

      {isLoading ? (
        <ContentSkeleton rows={4} />
      ) : !data?.length ? (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">No announcements yet.</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {data.map((a) => {
            const expired = !!a.expiryDate && new Date(a.expiryDate) < new Date();
            return (
              <Card key={a._id}>
                <CardContent className="space-y-3 p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.pinned && <Pin className="h-4 w-4 text-[#FA731C]" aria-label="Pinned" />}
                    <h2 className="mr-auto break-words font-display text-lg font-bold">{a.title}</h2>
                    <Badge variant={a.category === "urgent" ? "destructive" : "default"}>{a.category}</Badge>
                    {expired && <Badge variant="outline">Expired</Badge>}
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm">{a.content}</p>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-muted-foreground">
                      {a.postedBy?.name ?? "Admin"} · {new Date(a.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                      {admin && ` · ${a.audience === "roles" ? a.roles.map(nice).join(", ") : AUDIENCE[a.audience]} · Read by ${a.readCount ?? 0}`}
                      {admin && a.acknowledgementRequired && ` · Confirmed by ${a.ackCount ?? 0}`}
                    </p>
                    <div className="flex gap-2">
                      {a.acknowledgementRequired &&
                        (a.acknowledged ? (
                          <span className="flex items-center gap-1 text-xs font-bold text-[#00885F]">
                            <CheckCircle className="h-4 w-4" /> Confirmed
                          </span>
                        ) : (
                          <Button size="sm" disabled={ack.isPending} onClick={() => ack.mutate(a._id)}>
                            I have read this
                          </Button>
                        ))}
                      {admin && (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Delete ${a.title}`}
                          onClick={() => window.confirm(`Delete "${a.title}"?`) && remove.mutate(a._id)}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New announcement</DialogTitle>
          </DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
            >
              <Field label="Title" required>
                <input aria-label="Title" className={inputCls} maxLength={140} required value={form.title} onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <Field label="Message" required>
                <textarea aria-label="Message" className={inputCls} rows={5} maxLength={4000} required value={form.content} onChange={(e) => set({ content: e.target.value })} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Who should see it">
                  <select aria-label="Who should see it" className={inputCls} value={form.audience} onChange={(e) => set({ audience: e.target.value as Announcement["audience"] })}>
                    {Object.entries(AUDIENCE).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Category">
                  <select aria-label="Category" className={`${inputCls} capitalize`} value={form.category} onChange={(e) => set({ category: e.target.value })}>
                    {["general", "policy", "urgent", "event", "holiday"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
              </div>
              {form.audience === "roles" && (
                <fieldset className="grid grid-cols-2 gap-2">
                  <legend className="mb-1 text-xs font-bold">Roles</legend>
                  {ROLES.map((r) => (
                    <label key={r} className="flex items-center gap-2 text-sm capitalize">
                      <input
                        type="checkbox"
                        checked={form.roles.includes(r)}
                        onChange={(e) => set({ roles: e.target.checked ? [...form.roles, r] : form.roles.filter((x) => x !== r) })}
                      />
                      {nice(r)}
                    </label>
                  ))}
                </fieldset>
              )}
              <Field label="Show until (optional)">
                <input
                  aria-label="Show until"
                  type="date"
                  className={inputCls}
                  min={new Date().toLocaleDateString("en-CA")}
                  value={form.expiryDate}
                  onChange={(e) => set({ expiryDate: e.target.value })}
                />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.pinned} onChange={(e) => set({ pinned: e.target.checked })} /> Keep at the top
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.acknowledgementRequired} onChange={(e) => set({ acknowledgementRequired: e.target.checked })} />
                Ask people to confirm they read it
              </label>
              <Button type="submit" className="w-full" disabled={create.isPending || (form.audience === "roles" && !form.roles.length)}>
                {create.isPending ? "Posting…" : "Post"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
