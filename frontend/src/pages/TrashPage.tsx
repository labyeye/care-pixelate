import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppLayout } from "@/components/layout/AppLayout";
import { FilterBar, matches } from "@/components/FilterBar";
import { ActionButton, RowActions } from "@/components/RowActions";
import { Card, CardContent } from "@/components/ui/card";
import { ContentSkeleton } from "@/components/ui/content-skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { trashAPI } from "@/services/api";

const KIND: Record<string, string> = {
  Patient: "Patient",
  Doctor: "Doctor",
  Appointment: "Appointment",
  LabOrder: "Lab order",
  Medicine: "Medicine",
  Vendor: "Vendor",
  Department: "Department",
  Clinic: "Location",
  Announcement: "Announcement",
};

export default function TrashPage() {
  const { user } = useAuth();
  const isOwner = user?.role === "tenant_owner" || user?.role === "super_admin";
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const { data = [], isLoading } = useQuery({
    queryKey: ["trash", kind],
    queryFn: () => trashAPI.list(kind === "all" ? undefined : kind),
  });

  const act = useMutation({
    mutationFn: ({ id, purge }: { id: string; purge?: boolean }): Promise<unknown> => (purge ? trashAPI.purge(id) : trashAPI.restore(id)),
    onSuccess: (_r, v) => {
      toast.success(v.purge ? "Deleted for good" : "Restored");
      qc.invalidateQueries(); // the record is back in its own list, the summary cards and here
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const rows = data.filter((t) => matches(q, t.label, t.deletedByName));

  return (
    <AppLayout title="Trash">
      <p className="mb-4 text-muted-foreground">
        Deleted records stay here until {isOwner ? "you remove" : "the owner removes"} them. Restoring puts a record back exactly as it was.
      </p>
      <FilterBar
        search={q}
        onSearch={setQ}
        placeholder="Search by name or who deleted it…"
        filters={[
          {
            kind: "select",
            key: "kind",
            label: "Type",
            value: kind,
            onChange: setKind,
            options: Object.entries(KIND).map(([value, label]) => ({ value, label })),
          },
        ]}
      />
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4"><ContentSkeleton rows={6} /></div>
          ) : !rows.length ? (
            <p className="p-6 text-center text-muted-foreground">
              {data.length ? "Nothing matches your search." : "Trash is empty."}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Record</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Deleted by</TableHead>
                  <TableHead>Deleted on</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((t) => (
                  <TableRow key={t._id}>
                    <TableCell className="font-bold">{t.label || "—"}</TableCell>
                    <TableCell>{KIND[t.modelName] ?? t.modelName}</TableCell>
                    <TableCell>{t.deletedByName || "—"}</TableCell>
                    <TableCell>{new Date(t.createdAt).toLocaleString("en-IN")}</TableCell>
                    <TableCell>
                      <RowActions>
                        <ActionButton label="Restore" icon={RotateCcw} disabled={act.isPending} onClick={() => act.mutate({ id: t._id })} />
                        {isOwner && (
                          <ActionButton
                            label="Delete for good"
                            icon={Trash2}
                            className="text-red-600"
                            disabled={act.isPending}
                            onClick={() =>
                              window.confirm(`Delete ${t.label} for good? This cannot be undone.`) && act.mutate({ id: t._id, purge: true })
                            }
                          />
                        )}
                      </RowActions>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </AppLayout>
  );
}
