import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import PageHeader from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import CreateIssueDialog from "@/components/workspace/CreateIssueDialog";
import AssignIssueDialog from "@/components/workspace/AssignIssueDialog";

type Filter = "all" | "critical" | "major" | "minor";
type StatusFilter =
  | "all"
  | "pending_approval"
  | "approved"
  | "assigned"
  | "closed";

interface Issue {
  id: string;
  feedback_text: string;
  submitted_by?: string | null;
  priority: string | null;
  ai_status: string | null;
  project_id: string;
  category: string | null;
  ai_analysis: any;
  recurring_count: number | null;
  assigned_engineer: string | null;
  assigned_to?: string | null;
  issue_status?: string | null;
  issue_approved?: boolean | null;
  reassignment_status?: string | null;
  reassignment_reason?: string | null;
  evidence_url?: string | null;
  projectName?: string;
  assignedEngineerName?: string;
}

const priorityKey = (p: string | null) => {
  const value = p?.toLowerCase();

  if (value === "critical" || value === "high") return "critical";
  if (value === "major" || value === "medium") return "major";
  if (value === "minor" || value === "low") return "minor";

  return "major";
};

const priorityStyle = (p: string) =>
  p === "critical"
    ? "bg-destructive/15 text-destructive"
    : p === "major"
    ? "bg-warning/15 text-warning"
    : "bg-success/15 text-success";

const issueStatusStyle = (s: string | null | undefined) =>
  s === "closed"
    ? "bg-muted text-muted-foreground"
    : s === "approved"
    ? "bg-success/15 text-success"
    : s === "assigned" || s === "in_progress"
    ? "bg-accent-soft text-accent"
    : "bg-warning/15 text-warning";

const IssuesPage = () => {
  const { t } = useTranslation();
  const { user } = useAuth();

  const canCreate = user?.role === "project_engineer";
  const isManager =
    user?.role === "project_manager" || user?.role === "super_admin";
  const isEngineer = user?.role === "project_engineer";

  const [filter, setFilter] = useState<Filter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [openCard, setOpenCard] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;

    setLoading(true);

    let projQ = supabase.from("projects").select("id, project_name");

    if (user.role !== "super_admin" && user.companyId) {
      projQ = projQ.eq("company_id", user.companyId);
    }

    const { data: projects, error: projectError } = await projQ;

    if (projectError) {
      toast.error(projectError.message);
      setLoading(false);
      return;
    }

    const projectIds = (projects ?? []).map((p) => p.id);
    const projectMap = new Map(
      (projects ?? []).map((p) => [p.id, p.project_name])
    );

    if (!projectIds.length) {
      setIssues([]);
      setLoading(false);
      return;
    }

    const { data: feedbackRows, error: feedbackError } = await (
      supabase.from("feedback") as any
    )
      .select(`
        id,
        feedback_text,
        submitted_by,
        priority,
        ai_status,
        project_id,
        category,
        ai_analysis,
        recurring_count,
        display_updated_at,
        created_at
      `)
      .in("project_id", projectIds)
      .order("display_updated_at", { ascending: false });

    if (feedbackError) {
      toast.error(feedbackError.message);
      setIssues([]);
      setLoading(false);
      return;
    }

    const feedbackIds: string[] = (feedbackRows ?? []).map((i: any) => i.id);

    if (!feedbackIds.length) {
      setIssues([]);
      setLoading(false);
      return;
    }

    const { data: issueRows, error: issueError } = await (
      supabase.from("issues") as any
    )
      .select(`
        feedback_id,
        assigned_to,
        assigned_engineer,
        issue_status,
        issue_approved,
        reassignment_status,
        reassignment_reason,
        evidence_url
      `)
      .in("feedback_id", feedbackIds);

    if (issueError) {
      toast.error(issueError.message);
      setLoading(false);
      return;
    }

    const issueMap = new Map(
      (issueRows ?? []).map((i: any) => [i.feedback_id, i])
    );

    const engineerIds: string[] = [
      ...new Set(
        (issueRows ?? [])
          .map((i: any) => i.assigned_engineer || i.assigned_to)
          .filter(Boolean)
      ),
    ] as string[];

    let engineerMap = new Map<string, string>();

    if (engineerIds.length > 0) {
      const { data: engineers } = await supabase
        .from("users")
        .select("id, full_name")
        .in("id", engineerIds);

      engineerMap = new Map(
        (engineers ?? []).map((e: any) => [e.id, e.full_name])
      );
    }

    setIssues(
      (feedbackRows ?? []).map((i: any) => {
        const issueRow: any = issueMap.get(i.id);
        const assignedEngineer =
          issueRow?.assigned_engineer || issueRow?.assigned_to || null;

        return {
          ...i,
          submitted_by: i.submitted_by ?? null,
          assigned_engineer: assignedEngineer,
          assigned_to: assignedEngineer,
          issue_status: issueRow?.issue_status ?? "pending_approval",
          issue_approved: issueRow?.issue_approved ?? false,
          reassignment_status: issueRow?.reassignment_status ?? "none",
          reassignment_reason: issueRow?.reassignment_reason ?? null,
          evidence_url: issueRow?.evidence_url ?? null,
          recurring_count: i.recurring_count ?? 0,
          projectName: projectMap.get(i.project_id) ?? "—",
          assignedEngineerName: assignedEngineer
            ? engineerMap.get(assignedEngineer) ?? "Assigned engineer"
            : "",
        };
      })
    );

    setLoading(false);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    return issues.filter((i) => {
      const engineerMatch =
        !isEngineer ||
        i.submitted_by === user?.id ||
        i.assigned_engineer === user?.id;

      const priorityMatch =
        filter === "all" || priorityKey(i.priority) === filter;

      const statusMatch =
        !isManager ||
        statusFilter === "all" ||
        i.issue_status === statusFilter;

      return engineerMatch && priorityMatch && statusMatch;
    });
  }, [issues, filter, statusFilter, isEngineer, isManager, user?.id]);

  const approveIssue = async (feedbackId: string) => {
    if (!isManager) {
      toast.error("Only project managers can approve issues.");
      return;
    }

    const { error } = await (supabase.from("issues") as any)
      .update({
        issue_approved: true,
        issue_status: "approved",
      })
      .eq("feedback_id", feedbackId);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success("Issue approved.");
    await load();
  };

  const openAssign = (issue: Issue) => {
    if (!issue.issue_approved) {
      toast.error("Approve the issue first before assigning it.");
      return;
    }

    setSelectedIssue(issue);
    setAssignOpen(true);
  };

  const requestReassignment = async (feedbackId: string) => {
    const reason = window.prompt("Reason for reassignment? Optional.");

    const { error } = await (supabase.from("issues") as any)
      .update({
        reassignment_status: "pending",
        reassignment_reason: reason || null,
      })
      .eq("feedback_id", feedbackId);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success("Reassignment request sent.");
    await load();
  };

  const approveReassignment = async (feedbackId: string) => {
    if (!isManager) {
      toast.error("Only project managers can approve reassignment.");
      return;
    }

    const { error } = await (supabase.from("issues") as any)
      .update({
        reassignment_status: "approved",
        assigned_engineer: null,
        assigned_to: null,
        issue_status: "approved",
      })
      .eq("feedback_id", feedbackId);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success("Reassignment approved. Assign a new engineer.");
    await load();
  };

  const denyReassignment = async (feedbackId: string) => {
    if (!isManager) {
      toast.error("Only project managers can deny reassignment.");
      return;
    }

    const { error } = await (supabase.from("issues") as any)
      .update({
        reassignment_status: "denied",
      })
      .eq("feedback_id", feedbackId);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success("Reassignment denied.");
    await load();
  };

  const closeIssue = async (feedbackId: string) => {
    if (!isManager) {
      toast.error("Only project managers can close issues.");
      return;
    }

    const { error } = await (supabase.from("issues") as any)
      .update({
        issue_status: "closed",
      })
      .eq("feedback_id", feedbackId);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success("Issue closed.");
    await load();
  };

  const handleDelete = async (feedbackId: string) => {
    if (!isManager) {
      toast.error("Only project managers can delete issues.");
      return;
    }

    const confirmed = window.confirm(
      "Are you sure you want to delete this issue?"
    );

    if (!confirmed) return;

    const { error: issueDeleteError } = await (supabase.from("issues") as any)
      .delete()
      .eq("feedback_id", feedbackId);

    if (issueDeleteError) {
      toast.error(issueDeleteError.message);
      return;
    }

    const { error: feedbackDeleteError } = await supabase
      .from("feedback")
      .delete()
      .eq("id", feedbackId);

    if (feedbackDeleteError) {
      toast.error(feedbackDeleteError.message);
      return;
    }

    toast.success("Issue deleted.");
    await load();
  };

  const uploadEvidence = async (feedbackId: string) => {
    const input = document.createElement("input");

    input.type = "file";
    input.accept = "image/*,.pdf";

    input.onchange = async () => {
      const file = input.files?.[0];

      if (!file) return;

      const fileName = `${feedbackId}/${Date.now()}-${file.name}`;

      const { error: uploadError } = await supabase.storage
        .from("issue-evidence")
        .upload(fileName, file, {
          upsert: true,
        });

      if (uploadError) {
        toast.error(uploadError.message);
        return;
      }

      const { data } = supabase.storage
        .from("issue-evidence")
        .getPublicUrl(fileName);

      const { error: updateError } = await (supabase.from("issues") as any)
        .update({
          evidence_url: data.publicUrl,
        })
        .eq("feedback_id", feedbackId);

      if (updateError) {
        toast.error(updateError.message);
        return;
      }

      toast.success("Evidence uploaded.");
      await load();
    };

    input.click();
  };

  return (
    <div>
      <PageHeader
        eyebrow={t("common.workspace")}
        title={t("issues.title")}
        description={
          isEngineer
            ? "View issues you reported or assigned to you."
            : t("issues.subtitle")
        }
        actions={
          canCreate && (
            <Button
              onClick={() => setCreateOpen(true)}
              className="rounded-full bg-gradient-accent text-accent-foreground border-0 shadow-card"
            >
              <Plus className="h-4 w-4 me-1.5" />
              Create issue
            </Button>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <span className="me-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {t("issues.filterByPriority")}:
        </span>

        {(["all", "critical", "major", "minor"] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition-smooth ${
              filter === f
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-muted-foreground hover:text-foreground"
            }`}
          >
            {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>

      {isManager && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className="me-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Status:
          </span>

          {(
            [
              "all",
              "pending_approval",
              "approved",
              "assigned",
              "closed",
            ] as StatusFilter[]
          ).map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-smooth ${
                statusFilter === s
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              {s === "all"
                ? "All"
                : s.replace("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}
            </button>
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        <ul className="divide-y divide-border">
          {filtered.map((i) => {
            const ai = i.ai_analysis;
            const pk = priorityKey(ai?.priority || i.priority);
            const isAssignedToMe = i.assigned_engineer === user?.id;
            const issueApproved = Boolean(i.issue_approved);
            const isClosed = i.issue_status === "closed";
            const reassignmentPending = i.reassignment_status === "pending";

            return (
              <li key={i.id} className="px-6 py-5">
                <div
                  onClick={() => setOpenCard(openCard === i.id ? null : i.id)}
                  className={`cursor-pointer rounded-2xl border bg-card p-5 transition-all duration-300 ${
                    openCard === i.id
                      ? "border-primary/30 shadow-xl"
                      : "hover:shadow-lg"
                  }`}
                >
                  <div className="grid grid-cols-[1fr_auto] items-start gap-4">
                    <div className="min-w-0">
                      <p className="text-lg font-semibold leading-7 text-foreground">
                        {ai?.issue_summary || i.feedback_text?.split("\n")[0]}
                      </p>

                      <p className="mt-1 text-sm text-muted-foreground">
                        {i.projectName}
                      </p>
                    </div>

                    <div className="flex min-w-[300px] flex-wrap items-center justify-end gap-3">
                      <span
                        className={`inline-flex h-9 w-[90px] items-center justify-center rounded-full text-xs font-semibold ${priorityStyle(
                          pk
                        )}`}
                      >
                        {ai?.priority || t(`common.${pk}`)}
                      </span>

                      <span
                        className={`inline-flex h-9 min-w-[130px] items-center justify-center rounded-full px-3 text-xs font-semibold ${issueStatusStyle(
                          i.issue_status
                        )}`}
                      >
                        {i.issue_status ?? "pending_approval"}
                      </span>

                      {isManager && (
                        <Button
                          variant="destructive"
                          size="sm"
                          className="h-9 w-[90px] rounded-full px-0 text-sm font-semibold"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(i.id);
                          }}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </div>

                  <div
                    className={`mt-5 grid grid-cols-1 gap-4 overflow-hidden transition-all duration-500 md:grid-cols-2 ${
                      openCard === i.id
                        ? "max-h-[1800px] opacity-100"
                        : "max-h-0 opacity-0"
                    }`}
                  >
                    <div className="rounded-xl border bg-background p-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        AI Explanation
                      </p>
                      <p className="text-sm leading-6">
                        {ai?.ai_explanation || "No explanation provided."}
                      </p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Recommended Action
                      </p>
                      <p className="text-sm leading-6">
                        {ai?.recommended_action ||
                          "No recommendation provided."}
                      </p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Responsible Party
                      </p>
                      <p className="text-sm leading-6">
                        {ai?.responsible_party || "Unclear"}
                      </p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        SBC Relation
                      </p>
                      <p className="text-sm leading-6">
                        {ai?.sbc_relation || "No SBC relation provided."}
                      </p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Category
                      </p>
                      <p className="text-sm leading-6">
                        {ai?.category || i.category || "General"}
                      </p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Recurring
                      </p>
                      <p className="text-sm leading-6">
                        {Number(i.recurring_count ?? ai?.recurring_count ?? 0) >
                        0
                          ? `Repeated ${Number(
                              i.recurring_count ?? ai?.recurring_count ?? 0
                            )} time(s)`
                          : "Not recurring"}
                      </p>
                    </div>

                    <div className="rounded-xl border bg-background p-4 md:col-span-2">
                      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Assignment & Manager Actions
                      </p>

                      <div className="flex flex-wrap items-center gap-2">
                        {!issueApproved && isManager && !isClosed && (
                          <Button
                            className="rounded-full"
                            onClick={(e) => {
                              e.stopPropagation();
                              approveIssue(i.id);
                            }}
                          >
                            Approve Issue
                          </Button>
                        )}

                        {issueApproved && i.assigned_engineer && (
                          <div className="inline-flex items-center rounded-full bg-primary/10 px-4 py-2 text-sm font-semibold text-primary">
                            Assigned to:{" "}
                            {i.assignedEngineerName || "Unknown engineer"}
                          </div>
                        )}

                        {issueApproved && isManager && !isClosed && (
                          <Button
                            className="rounded-full"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAssign(i);
                            }}
                          >
                            {i.assigned_engineer
                              ? "Reassign Engineer"
                              : "Assign Engineer"}
                          </Button>
                        )}

                        {isEngineer &&
                          isAssignedToMe &&
                          !reassignmentPending &&
                          !isClosed && (
                            <Button
  variant="outline"
  size="sm"
  className="h-9 rounded-full px-4 text-xs font-semibold"
  onClick={(e) => {
    e.stopPropagation();
    requestReassignment(i.id);
  }}
>
  Reassign
</Button>
                          )}

                        {isEngineer && isAssignedToMe && !isClosed && (
                          <Button
                            variant="outline"
                            className="rounded-full"
                            onClick={(e) => {
                              e.stopPropagation();
                              uploadEvidence(i.id);
                            }}
                          >
                            Upload Evidence
                          </Button>
                        )}

                        {i.evidence_url && (
                          <a
                            href={i.evidence_url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center rounded-full bg-secondary px-4 py-2 text-sm font-semibold text-primary underline"
                          >
                            View Evidence
                          </a>
                        )}

                        {reassignmentPending && (
                          <div className="rounded-xl border bg-warning/10 p-3 text-sm">
                            <p className="font-semibold">
                              Reassignment requested
                            </p>
                            <p className="text-muted-foreground">
                              {i.reassignment_reason || "No reason provided."}
                            </p>
                          </div>
                        )}

                        {isManager && reassignmentPending && !isClosed && (
                          <>
                            <Button
                              className="rounded-full"
                              onClick={(e) => {
                                e.stopPropagation();
                                approveReassignment(i.id);
                              }}
                            >
                              Approve Reassignment
                            </Button>

                            <Button
                              variant="outline"
                              className="rounded-full"
                              onClick={(e) => {
                                e.stopPropagation();
                                denyReassignment(i.id);
                              }}
                            >
                              Deny Reassignment
                            </Button>
                          </>
                        )}

                        {isManager && issueApproved && !isClosed && (
                          <Button
                            variant="destructive"
                            className="rounded-full"
                            onClick={(e) => {
                              e.stopPropagation();
                              closeIssue(i.id);
                            }}
                          >
                            Close Issue
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}

          {!loading && filtered.length === 0 && (
            <li className="px-6 py-12 text-center text-sm text-muted-foreground">
              No issues to show.
            </li>
          )}

          {loading && (
            <li className="px-6 py-12 text-center text-sm text-muted-foreground">
              Loading…
            </li>
          )}
        </ul>
      </div>

      <CreateIssueDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={load}
      />

      <AssignIssueDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        issueId={selectedIssue?.id ?? null}
        onAssigned={load}
      />
    </div>
  );
};

export default IssuesPage;