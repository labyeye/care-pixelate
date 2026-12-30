import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Field, inputCls } from "@/components/forms/WizardModal";
import { AppLayout } from "@/components/layout/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supportAPI, type SupportTicket } from "@/services/api";

const TOPICS = ["patients", "appointments", "consultations", "lab", "pharmacy", "billing", "whatsapp", "reports", "login", "settings", "other"];
const PRIORITY = ["low", "medium", "high", "critical"];
const STATUS: Record<SupportTicket["status"], { text: string; variant: "default" | "secondary" | "success" | "outline" }> = {
  open: { text: "Open", variant: "secondary" },
  in_progress: { text: "In progress", variant: "default" },
  resolved: { text: "Resolved", variant: "success" },
  closed: { text: "Closed", variant: "outline" },
};
const EMPTY = { subject: "", issueType: "other", priority: "medium", description: "" };
const when = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function SupportPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const { data = [], isLoading } = useQuery({ queryKey: ["support"], queryFn: supportAPI.list });
  const ticket = data.find((t) => t._id === openId);
  const refresh = () => qc.invalidateQueries({ queryKey: ["support"] });
  const onError = (e: Error) => toast.error(e.message);

  const create = useMutation({
    mutationFn: () => supportAPI.create(form!),
    onSuccess: () => {
      toast.success("Ticket raised. We reply right here.");
      setForm(null);
      refresh();
    },
    onError,
  });
  const reply = useMutation({
    mutationFn: () => supportAPI.reply(openId!, message),
    onSuccess: () => {
      setMessage("");
      refresh();
    },
    onError,
  });
  const close = useMutation({ mutationFn: () => supportAPI.close(openId!), onSuccess: refresh, onError });
  const set = (p: Partial<typeof EMPTY>) => setForm((f) => (f ? { ...f, ...p } : f));

  return (
    <AppLayout title="Support">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">Stuck on something? Ask the NestDoc team. Please don't include patient names or reports.</p>
        <Button onClick={() => setForm(EMPTY)}>
          <Plus className="mr-1 h-4 w-4" /> Raise ticket
        </Button>
      </div>
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4"><ContentSkeleton rows={5} /></div>
          ) : !data.length ? (
            <p className="p-6 text-center text-muted-foreground">No tickets yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Raised</TableHead>
                  <TableHead>Replies</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((t) => (
                  <TableRow key={t._id} className="cursor-pointer" onClick={() => setOpenId(t._id)}>
                    <TableCell className="font-mono text-xs">{t.ticketNumber}</TableCell>
                    <TableCell>
                      <button type="button" className="text-left font-bold hover:underline" onClick={() => setOpenId(t._id)}>
                        {t.subject}
                      </button>
                    </TableCell>
                    <TableCell className="capitalize">{t.priority}</TableCell>
                    <TableCell><Badge variant={STATUS[t.status].variant}>{STATUS[t.status].text}</Badge></TableCell>
                    <TableCell>{when(t.createdAt)}</TableCell>
                    <TableCell>{t.replies.length}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Raise a ticket</DialogTitle></DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
            >
              <Field label="Subject" required>
                <input aria-label="Subject" className={inputCls} maxLength={200} required value={form.subject} onChange={(e) => set({ subject: e.target.value })} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Topic">
                  <select aria-label="Topic" className={`${inputCls} capitalize`} value={form.issueType} onChange={(e) => set({ issueType: e.target.value })}>
                    {TOPICS.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </Field>
                <Field label="Priority">
                  <select aria-label="Priority" className={`${inputCls} capitalize`} value={form.priority} onChange={(e) => set({ priority: e.target.value })}>
                    {PRIORITY.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="What happened?" required>
                <textarea aria-label="What happened?" className={inputCls} rows={6} maxLength={2000} required value={form.description} onChange={(e) => set({ description: e.target.value })} />
              </Field>
              <Button type="submit" className="w-full" disabled={create.isPending}>{create.isPending ? "Sending…" : "Send"}</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!ticket} onOpenChange={(o) => { if (!o) { setOpenId(null); setMessage(""); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          {ticket && (
            <>
              <DialogHeader><DialogTitle>{ticket.subject}</DialogTitle></DialogHeader>
              <p className="text-xs text-muted-foreground">
                {ticket.ticketNumber} · {STATUS[ticket.status].text} · {when(ticket.createdAt)}
              </p>
              <p className="whitespace-pre-wrap break-words text-sm">{ticket.description}</p>
              {ticket.replies.map((r) => (
                <div key={r._id} className={`border-2 border-black p-3 ${r.source === "platform" ? "bg-[#EEF4FF]" : ""}`}>
                  <p className="text-xs font-bold">{r.authorName || "Support"} · {when(r.createdAt)}</p>
                  <p className="whitespace-pre-wrap break-words text-sm">{r.message}</p>
                </div>
              ))}
              {ticket.status === "closed" ? (
                <p className="text-sm text-muted-foreground">This ticket is closed.</p>
              ) : (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    reply.mutate();
                  }}
                >
                  <textarea aria-label="Your reply" placeholder="Write a reply…" className={inputCls} rows={3} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
                  <div className="flex gap-2">
                    <Button type="submit" disabled={reply.isPending || !message.trim()}>Send reply</Button>
                    <Button type="button" variant="outline" disabled={close.isPending} onClick={() => close.mutate()}>Close ticket</Button>
                  </div>
                </form>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
