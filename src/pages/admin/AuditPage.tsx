import { useEffect, useMemo, useState } from "react";
import {
  LogIn,
  UserCog,
  ShieldAlert,
  Building2,
  Pause,
  Play,
  Settings2,
  Search,
  Download,
  Activity,
} from "lucide-react";
import PageHeader from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type AuditType =
  | "login"
  | "account_change"
  | "role_change"
  | "tenant_created"
  | "tenant_suspended"
  | "tenant_activated"
  | "security"
  | "activity";

type Severity = "info" | "warning" | "critical";

type ActivityLogRow = {
  id: string;
  tenant_id: string | null;
  user_id: string | null;
  action: string | null;
  entity_type: string | null;
  entity_id: string | null;
  description: string | null;
  created_at: string | null;
  metadata: Record<string, any> | null;
};

type UserRow = {
  id: string;
  full_name: string | null;
  email: string | null;
};

type CompanyRow = {
  id: string;
  name: string | null;
};

type AuditEvent = {
  id: string;
  type: AuditType;
  severity: Severity;
  message: string;
  actor: string;
  target?: string;
  ip?: string;
  ts: string;
  rawDate: string;
};

const filters = [
  { key: "all", label: "All events" },
  { key: "login", label: "Logins" },
  { key: "role_change", label: "Roles" },
  { key: "tenant_created", label: "Tenants" },
  { key: "security", label: "Security" },
] as const;

const iconFor = (type: AuditType) => {
  switch (type) {
    case "login":
      return LogIn;
    case "account_change":
      return Settings2;
    case "role_change":
      return UserCog;
    case "tenant_created":
      return Building2;
    case "tenant_suspended":
      return Pause;
    case "tenant_activated":
      return Play;
    case "security":
      return ShieldAlert;
    default:
      return Activity;
  }
};

const severityStyle = (severity: Severity) =>
  severity === "critical"
    ? "bg-destructive/10 text-destructive"
    : severity === "warning"
      ? "bg-warning/10 text-warning"
      : "bg-accent-soft text-accent";

const getRelativeTime = (dateValue: string) => {
  const date = new Date(dateValue);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();

  const mins = Math.floor(diffMs / 60000);
  const hours = Math.floor(diffMs / 3600000);
  const days = Math.floor(diffMs / 86400000);

  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  if (hours < 24) return `${hours} h ago`;
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
};

const getType = (row: ActivityLogRow): AuditType => {
  const action = (row.action || "").toLowerCase();
  const entity = (row.entity_type || "").toLowerCase();
  const desc = (row.description || "").toLowerCase();

  if (action.includes("login") || desc.includes("login")) return "login";
  if (action.includes("role") || desc.includes("role")) return "role_change";
  if (action.includes("suspend") || desc.includes("suspend")) return "tenant_suspended";
  if (action.includes("activate") || desc.includes("activate")) return "tenant_activated";
  if (
    action.includes("tenant_created") ||
    action.includes("company_created") ||
    (entity === "companies" && action.includes("create"))
  )
    return "tenant_created";
  if (
    action.includes("security") ||
    action.includes("mfa") ||
    action.includes("2fa") ||
    action.includes("failed") ||
    desc.includes("failed") ||
    desc.includes("blocked")
  )
    return "security";

  if (entity === "users") return "account_change";
  if (entity === "companies") return "tenant_created";

  return "activity";
};

const getSeverity = (row: ActivityLogRow): Severity => {
  const text = `${row.action || ""} ${row.description || ""}`.toLowerCase();

  if (
    text.includes("critical") ||
    text.includes("failed") ||
    text.includes("blocked") ||
    text.includes("breach") ||
    text.includes("unauthorized")
  )
    return "critical";

  if (
    text.includes("warning") ||
    text.includes("suspend") ||
    text.includes("disabled") ||
    text.includes("payment")
  )
    return "warning";

  return "info";
};

const AuditPage = () => {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]["key"]>("all");
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadAuditLogs = async () => {
      setLoading(true);

      const [logsResult, usersResult, companiesResult] = await Promise.all([
      (supabase as any)
          .from("activity_logs")
          .select("id, tenant_id, user_id, action, entity_type, entity_id, description, created_at, metadata")
          .order("created_at", { ascending: false })
          .limit(100),

        supabase.from("users").select("id, full_name, email"),

        supabase.from("companies").select("id, name"),
      ]);

      if (logsResult.error) {
        console.error("Failed to load audit logs:", logsResult.error);
        toast.error("Failed to load audit logs");
        setEvents([]);
        setLoading(false);
        return;
      }

      const users = (usersResult.data ?? []) as UserRow[];
      const companies = (companiesResult.data ?? []) as CompanyRow[];
      const logs = (logsResult.data ?? []) as ActivityLogRow[];

      const userMap = new Map(users.map((u) => [u.id, u]));
      const companyMap = new Map(companies.map((c) => [c.id, c]));

      const mapped: AuditEvent[] = logs.map((row) => {
        const user = row.user_id ? userMap.get(row.user_id) : null;
        const company =
          row.tenant_id
            ? companyMap.get(row.tenant_id)
            : row.entity_type === "companies" && row.entity_id
              ? companyMap.get(row.entity_id)
              : null;

        const type = getType(row);
        const severity = getSeverity(row);
        const metadata = row.metadata ?? {};

        const actor =
          metadata.actor_email ||
          metadata.actor ||
          user?.email ||
          user?.full_name ||
          "system";

        const target =
          metadata.target ||
          metadata.target_email ||
          metadata.company_name ||
          company?.name ||
          undefined;

        return {
          id: row.id,
          type,
          severity,
          message: row.description || row.action || "Platform activity recorded",
          actor,
          target,
          ip: metadata.ip || metadata.ip_address || undefined,
          ts: row.created_at ? getRelativeTime(row.created_at) : "Unknown time",
          rawDate: row.created_at || "",
        };
      });

      setEvents(mapped);
      setLoading(false);
    };

    loadAuditLogs();
  }, []);

  const filtered = useMemo(() => {
    return events.filter((event) => {
      const q = query.toLowerCase();

      const matchesQuery =
        !q ||
        event.message.toLowerCase().includes(q) ||
        event.actor.toLowerCase().includes(q) ||
        event.id.toLowerCase().includes(q) ||
        event.type.toLowerCase().includes(q) ||
        (event.target?.toLowerCase().includes(q) ?? false);

      const matchesFilter =
        filter === "all" ||
        event.type === filter ||
        (filter === "tenant_created" && event.type.startsWith("tenant_"));

      return matchesQuery && matchesFilter;
    });
  }, [events, query, filter]);

  const exportCsv = () => {
    if (filtered.length === 0) {
      toast.error("No audit logs to export");
      return;
    }

    const headers = ["ID", "Type", "Severity", "Message", "Actor", "Target", "IP", "Date"];

    const rows = filtered.map((event) => [
      event.id,
      event.type,
      event.severity,
      event.message,
      event.actor,
      event.target || "",
      event.ip || "",
      event.rawDate,
    ]);

    const csv = [headers, ...rows]
      .map((row) =>
        row
          .map((value) => `"${String(value).replace(/"/g, '""')}"`)
          .join(",")
      )
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();

    URL.revokeObjectURL(url);
    toast.success("Audit logs exported");
  };

  return (
    <>
      <PageHeader
        eyebrow="Audit Logs"
        title="Security & activity log"
        description="Immutable record of platform events. Retained for 7 years."
        actions={
          <Button
            onClick={exportCsv}
            variant="outline"
            className="rounded-full"
          >
            <Download className="h-4 w-4 mr-1.5" />
            Export
          </Button>
        }
      />

      <div className="flex flex-col md:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search events, actors, targets..."
            className="pl-10 h-11 rounded-xl"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-secondary rounded-xl overflow-x-auto">
          {filters.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-smooth ${
                filter === f.key
                  ? "bg-card shadow-sm text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-card border border-border rounded-2xl shadow-card divide-y divide-border overflow-hidden">
        {loading ? (
          <div className="px-6 py-16 text-center text-muted-foreground text-sm">
            Loading audit logs...
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center text-muted-foreground text-sm">
            No events match your filters.
          </div>
        ) : (
          filtered.map((event) => {
            const Icon = iconFor(event.type);

            return (
              <div
                key={event.id}
                className="px-6 py-4 flex items-start gap-4 hover:bg-secondary/30 transition-smooth"
              >
                <div
                  className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${severityStyle(
                    event.severity
                  )}`}
                >
                  <Icon className="h-4 w-4" />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium">{event.message}</p>
                    <span
                      className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded font-semibold ${severityStyle(
                        event.severity
                      )}`}
                    >
                      {event.severity}
                    </span>
                  </div>

                  <p className="text-xs text-muted-foreground mt-0.5">
                    <span className="font-medium text-foreground/80">
                      {event.actor}
                    </span>

                    {event.target && (
                      <>
                        {" "}
                        →{" "}
                        <span className="font-medium text-foreground/80">
                          {event.target}
                        </span>
                      </>
                    )}

                    {event.ip && <> · IP {event.ip}</>}

                    <> · <span className="font-mono">{event.id.slice(0, 8)}</span></>
                  </p>
                </div>

                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  {event.ts}
                </span>
              </div>
            );
          })
        )}
      </div>
    </>
  );
};

export default AuditPage;
