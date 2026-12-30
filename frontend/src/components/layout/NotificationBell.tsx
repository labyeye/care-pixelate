import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { notificationsAPI } from "@/services/api";

export function NotificationBell() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // ponytail: polls every 2 minutes; move to a socket if people need it the same second.
  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: notificationsAPI.list,
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
  });
  const unread = data?.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const mark = async (id?: string) => {
    await notificationsAPI.read(id).catch(() => {});
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        className="relative flex h-11 w-11 items-center justify-center border-2 border-black bg-white shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] transition-colors hover:bg-[#F8FAFF]"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-2 -top-2 min-w-5 border-2 border-black bg-[#FA731C] px-1 text-center text-[11px] font-bold leading-4 text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-16 z-50 border-2 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-14 sm:w-80">
          <div className="flex items-center justify-between border-b-2 border-black bg-[#024BAB] px-4 py-2.5 text-white">
            <p className="text-sm font-bold">Notifications</p>
            {unread > 0 && (
              <button type="button" className="text-xs underline" onClick={() => mark()}>
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {!data?.items.length ? (
              <p className="p-6 text-center text-sm text-muted-foreground">Nothing new. Bookings, reports and announcements show up here.</p>
            ) : (
              data.items.map((n) => (
                <button
                  key={n._id}
                  type="button"
                  onClick={() => {
                    if (!n.read) mark(n._id);
                    setOpen(false);
                    if (n.link) navigate(n.link);
                  }}
                  className={`block w-full border-b border-black/10 px-4 py-3 text-left hover:bg-[#024BAB]/5 ${n.read ? "" : "bg-[#EEF4FF]"}`}
                >
                  <span className="block text-sm font-bold">{n.title}</span>
                  {n.body && <span className="block break-words text-xs text-muted-foreground">{n.body}</span>}
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {new Date(n.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
