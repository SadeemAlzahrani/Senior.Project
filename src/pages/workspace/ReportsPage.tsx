import { useCallback, useEffect, useState } from "react";
import { Check, Download, FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import jsPDF from "jspdf";
import PageHeader from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/permissions";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Report {
  id: string;
  project_name: string;
  compliance_score: number;
  status: "approved" | "pending";
  created_at: string;
}

interface ReportIssue {
  feedback_id: string;
  feedback_text: string;
  priority: string | null;
  category: string | null;
  recurring_count: number | null;
  ai_analysis: any;
  issue_status: string | null;
  issue_approved: boolean | null;
  assigned_engineer: string | null;
  assigned_to: string | null;
  evidence_url: string | null;
  assignedEngineerName?: string;
}

const ReportsPage = () => {
  const { t } = useTranslation();
  const { user } = useAuth();

  const canApprove = can(user?.role, "approveReport");

  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [openReportId, setOpenReportId] = useState<string | null>(null);

  const [issuesByProject, setIssuesByProject] = useState<
    Record<string, ReportIssue[]>
  >({});

  const load = useCallback(async () => {
    if (!user) return;

    setLoading(true);

    let q = supabase
      .from("projects")
      .select("id, project_name, compliance_score, created_at")
      .order("created_at", { ascending: false });

    if (user.role !== "super_admin" && user.companyId) {
      q = q.eq("company_id", user.companyId);
    }

    const { data, error } = await q;

    if (error) {
      toast.error(error.message);
      setLoading(false);
      return;
    }

    setReports(
      (data ?? []).map((p: any) => {
        const score = Number(p.compliance_score ?? 0);

        return {
          id: p.id,
          project_name: p.project_name,
          compliance_score: score,
          status: score >= 90 ? "approved" : "pending",
          created_at: p.created_at ?? "",
        };
      })
    );

    setLoading(false);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const approve = async (r: Report) => {
    setPendingId(r.id);

    const newScore = Math.max(r.compliance_score, 90);

    const { error } = await supabase
      .from("projects")
      .update({ compliance_score: newScore })
      .eq("id", r.id);

    setPendingId(null);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success(`Report for "${r.project_name}" approved.`);

    setReports((prev) =>
      prev.map((x) =>
        x.id === r.id
          ? { ...x, compliance_score: newScore, status: "approved" }
          : x
      )
    );
  };

  const loadProjectIssues = async (projectId: string) => {
    if (issuesByProject[projectId]) {
      return issuesByProject[projectId];
    }

    const { data: feedbackRows, error: feedbackError } = await (
      supabase.from("feedback") as any
    )
      .select(
        `
        id,
        feedback_text,
        priority,
        category,
        recurring_count,
        ai_analysis,
        project_id
      `
      )
      .eq("project_id", projectId);

    if (feedbackError) {
      toast.error(feedbackError.message);
      return [];
    }

    const feedbackIds = (feedbackRows ?? []).map((f: any) => f.id);

    if (!feedbackIds.length) {
      setIssuesByProject((prev) => ({
        ...prev,
        [projectId]: [],
      }));
      return [];
    }

    const { data: issueRows, error: issueError } = await (
      supabase.from("issues") as any
    )
      .select(
        `
        feedback_id,
        issue_status,
        issue_approved,
        assigned_engineer,
        assigned_to,
        evidence_url
      `
      )
      .in("feedback_id", feedbackIds);

    if (issueError) {
      toast.error(issueError.message);
      return [];
    }

    const issueMap = new Map(
      (issueRows ?? []).map((i: any) => [i.feedback_id, i])
    );

    const engineerIds = [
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

    const merged: ReportIssue[] = (feedbackRows ?? []).map((f: any) => {
      const issue = issueMap.get(f.id) as any;
      const assignedEngineer =
        issue?.assigned_engineer || issue?.assigned_to || null;

      return {
        feedback_id: f.id,
        feedback_text: f.feedback_text,
        priority: f.priority,
        category: f.category,
        recurring_count: f.recurring_count ?? 0,
        ai_analysis: f.ai_analysis,
        issue_status: issue?.issue_status ?? "pending_approval",
        issue_approved: issue?.issue_approved ?? false,
        assigned_engineer: assignedEngineer,
        assigned_to: assignedEngineer,
        evidence_url: issue?.evidence_url ?? null,
        assignedEngineerName: assignedEngineer
          ? engineerMap.get(assignedEngineer) ?? "Assigned engineer"
          : "Not assigned",
      };
    });

    setIssuesByProject((prev) => ({
      ...prev,
      [projectId]: merged,
    }));

    return merged;
  };

  const toggleReport = async (projectId: string) => {
    const next = openReportId === projectId ? null : projectId;
    setOpenReportId(next);

    if (next) {
      await loadProjectIssues(projectId);
    }
  };

  const addWrappedText = (
    doc: jsPDF,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight = 6
  ) => {
    const cleanText = text || "Not provided.";
    const lines = doc.splitTextToSize(cleanText, maxWidth);
    doc.text(lines, x, y);
    return y + lines.length * lineHeight;
  };

  const checkPageBreak = (doc: jsPDF, y: number, neededSpace = 35) => {
    if (y + neededSpace > 280) {
      doc.addPage();
      return 20;
    }
    return y;
  };

  const generateProjectPdf = async (report: Report) => {
    const issues = await loadProjectIssues(report.id);

    const totalIssues = issues.length;
    const closedIssues = issues.filter(
      (i) => i.issue_status === "closed"
    ).length;
    const openIssues = totalIssues - closedIssues;
    const criticalIssues = issues.filter((i) =>
      ["critical", "high"].includes(i.priority?.toLowerCase() ?? "")
    ).length;
    const recurringIssues = issues.filter(
      (i) => Number(i.recurring_count ?? 0) > 0
    ).length;

    const doc = new jsPDF("p", "mm", "a4");
    let y = 20;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text("Project Compliance Report", 14, y);

    y += 10;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(`Generated Date: ${new Date().toLocaleDateString()}`, 14, y);

    y += 12;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Project Information", 14, y);

    y += 8;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(`Project Name: ${report.project_name}`, 14, y);
    y += 7;
    doc.text(`Compliance Score: ${report.compliance_score}%`, 14, y);
    y += 7;
    doc.text(`Report Status: ${report.status}`, 14, y);
    y += 7;
    doc.text(
      `Project Created: ${
        report.created_at
          ? new Date(report.created_at).toLocaleDateString()
          : "Not available"
      }`,
      14,
      y
    );

    y += 12;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Issue Summary", 14, y);

    y += 8;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(`Total Issues: ${totalIssues}`, 14, y);
    doc.text(`Open Issues: ${openIssues}`, 75, y);
    doc.text(`Closed Issues: ${closedIssues}`, 135, y);

    y += 7;

    doc.text(`Critical / High Issues: ${criticalIssues}`, 14, y);
    doc.text(`Recurring Issues: ${recurringIssues}`, 75, y);

    y += 14;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Detailed Issues", 14, y);

    y += 8;

    if (!issues.length) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text("No issues found for this project.", 14, y);
    }

    issues.forEach((issue, index) => {
      y = checkPageBreak(doc, y, 55);

      const ai = issue.ai_analysis ?? {};
      const title =
        ai.issue_summary || issue.feedback_text?.split("\n")[0] || "Issue";

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(`${index + 1}. ${title}`, 14, y);

      y += 7;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(`Category: ${issue.category ?? "General"}`, 14, y);
      doc.text(`Priority: ${issue.priority ?? "Not specified"}`, 75, y);
      doc.text(`Status: ${issue.issue_status ?? "pending_approval"}`, 135, y);

      y += 7;

      doc.text(
        `Assigned Engineer: ${issue.assignedEngineerName ?? "Not assigned"}`,
        14,
        y
      );

      y += 7;

      doc.text(
        `Recurring: ${Number(issue.recurring_count ?? 0) > 0 ? "Yes" : "No"}`,
        14,
        y
      );

      doc.text(
        `Evidence: ${issue.evidence_url ? "Uploaded" : "Not uploaded"}`,
        75,
        y
      );

      y += 8;

      doc.setFont("helvetica", "bold");
      doc.text("AI Explanation:", 14, y);
      y += 5;

      doc.setFont("helvetica", "normal");
      y = addWrappedText(
        doc,
        ai.ai_explanation || "No explanation provided.",
        14,
        y,
        180,
        5
      );

      y += 4;
      y = checkPageBreak(doc, y, 30);

      doc.setFont("helvetica", "bold");
      doc.text("Recommended Action:", 14, y);
      y += 5;

      doc.setFont("helvetica", "normal");
      y = addWrappedText(
        doc,
        ai.recommended_action || "No recommendation provided.",
        14,
        y,
        180,
        5
      );

      y += 4;
      y = checkPageBreak(doc, y, 25);

      doc.setFont("helvetica", "bold");
      doc.text("SBC Relation:", 14, y);
      y += 5;

      doc.setFont("helvetica", "normal");
      y = addWrappedText(
        doc,
        ai.sbc_relation || "No SBC relation provided.",
        14,
        y,
        180,
        5
      );

      y += 10;
      doc.setDrawColor(220);
      doc.line(14, y, 196, y);
      y += 8;
    });

    const safeProjectName = report.project_name
      .replace(/[^a-z0-9]/gi, "_")
      .toLowerCase();

    doc.save(`${safeProjectName}_report.pdf`);
  };

  return (
    <div>
      <PageHeader
        eyebrow={t("common.workspace")}
        title={t("reports.title")}
        description="Generate project reports with issue status, AI analysis, assigned engineers, evidence, and approval status."
      />

      <div className="grid gap-4">
        {reports.map((r) => {
          const issues = issuesByProject[r.id] ?? [];

          const totalIssues = issues.length;
          const closedIssues = issues.filter(
            (i) => i.issue_status === "closed"
          ).length;
          const openIssues = totalIssues - closedIssues;
          const criticalIssues = issues.filter((i) =>
            ["critical", "high"].includes(i.priority?.toLowerCase() ?? "")
          ).length;
          const recurringIssues = issues.filter(
            (i) => Number(i.recurring_count ?? 0) > 0
          ).length;

          const isOpen = openReportId === r.id;

          return (
            <div
              key={r.id}
              className="rounded-2xl border border-border bg-card p-6 shadow-card transition-smooth hover:shadow-elevated"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-primary" />
                    <h3 className="font-display text-lg font-semibold">
                      {r.project_name}
                    </h3>
                  </div>

                  <p className="mt-1 text-xs text-muted-foreground">
                    Generated: {new Date().toLocaleDateString()}
                  </p>

                  <p className="mt-2 text-sm text-muted-foreground">
                    Compliance Score:{" "}
                    <span className="font-semibold text-foreground">
                      {r.compliance_score}%
                    </span>
                  </p>
                </div>

                <div className="flex flex-col items-end gap-3">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      r.status === "approved"
                        ? "bg-success/15 text-success"
                        : "bg-warning/15 text-warning"
                    }`}
                  >
                    {r.status === "approved" ? "Approved" : "Pending approval"}
                  </span>

                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      variant="outline"
                      className="rounded-full"
                      onClick={() => toggleReport(r.id)}
                    >
                      {isOpen ? "Hide Report" : "View Report"}
                    </Button>

                    {canApprove && r.status === "pending" && (
                      <Button
                        disabled={pendingId === r.id}
                        className="rounded-full border-0 bg-gradient-accent text-accent-foreground"
                        onClick={() => approve(r)}
                      >
                        <Check className="me-2 h-4 w-4" />
                        {pendingId === r.id ? "Approving..." : "Approve"}
                      </Button>
                    )}

                    <Button
                      className="rounded-full bg-gradient-accent text-accent-foreground border-0"
                      onClick={() => generateProjectPdf(r)}
                    >
                      <Download className="me-2 h-4 w-4" />
                      Download PDF
                    </Button>
                  </div>
                </div>
              </div>

              {isOpen && (
                <div className="mt-6 space-y-5">
                  <div className="grid gap-3 md:grid-cols-5">
                    <div className="rounded-xl border bg-background p-4">
                      <p className="text-xs uppercase text-muted-foreground">
                        Total Issues
                      </p>
                      <p className="mt-1 text-2xl font-bold">{totalIssues}</p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="text-xs uppercase text-muted-foreground">
                        Open Issues
                      </p>
                      <p className="mt-1 text-2xl font-bold">{openIssues}</p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="text-xs uppercase text-muted-foreground">
                        Closed Issues
                      </p>
                      <p className="mt-1 text-2xl font-bold">{closedIssues}</p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="text-xs uppercase text-muted-foreground">
                        Critical Issues
                      </p>
                      <p className="mt-1 text-2xl font-bold">
                        {criticalIssues}
                      </p>
                    </div>

                    <div className="rounded-xl border bg-background p-4">
                      <p className="text-xs uppercase text-muted-foreground">
                        Recurring Issues
                      </p>
                      <p className="mt-1 text-2xl font-bold">
                        {recurringIssues}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {issues.map((i) => {
                      const ai = i.ai_analysis ?? {};
                      const title =
                        ai.issue_summary ||
                        i.feedback_text?.split("\n")[0] ||
                        "Issue";

                      return (
                        <div
                          key={i.feedback_id}
                          className="rounded-xl border bg-background p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h4 className="font-semibold">{title}</h4>
                              <p className="mt-1 text-sm text-muted-foreground">
                                {i.category ?? "General"} •{" "}
                                {i.priority ?? "No priority"}
                              </p>
                            </div>

                            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold">
                              {i.issue_status ?? "pending_approval"}
                            </span>
                          </div>

                          <div className="mt-4 grid gap-3 md:grid-cols-2">
                            <div>
                              <p className="text-xs font-semibold uppercase text-muted-foreground">
                                Assigned Engineer
                              </p>
                              <p className="text-sm">
                                {i.assignedEngineerName ?? "Not assigned"}
                              </p>
                            </div>

                            <div>
                              <p className="text-xs font-semibold uppercase text-muted-foreground">
                                Recurring
                              </p>
                              <p className="text-sm">
                                {Number(i.recurring_count ?? 0) > 0
                                  ? "Yes"
                                  : "No"}
                              </p>
                            </div>

                            <div>
                              <p className="text-xs font-semibold uppercase text-muted-foreground">
                                AI Explanation
                              </p>
                              <p className="text-sm leading-6">
                                {ai.ai_explanation ||
                                  "No explanation provided."}
                              </p>
                            </div>

                            <div>
                              <p className="text-xs font-semibold uppercase text-muted-foreground">
                                Recommended Action
                              </p>
                              <p className="text-sm leading-6">
                                {ai.recommended_action ||
                                  "No recommendation provided."}
                              </p>
                            </div>

                            <div>
                              <p className="text-xs font-semibold uppercase text-muted-foreground">
                                SBC Relation
                              </p>
                              <p className="text-sm leading-6">
                                {ai.sbc_relation ||
                                  "No SBC relation provided."}
                              </p>
                            </div>

                            <div>
                              <p className="text-xs font-semibold uppercase text-muted-foreground">
                                Evidence
                              </p>
                              {i.evidence_url ? (
                                <a
                                  href={i.evidence_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-sm font-semibold text-primary underline"
                                >
                                  View Evidence
                                </a>
                              ) : (
                                <p className="text-sm">No evidence uploaded.</p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {!issues.length && (
                      <div className="rounded-xl border bg-background p-6 text-center text-sm text-muted-foreground">
                        No issues found for this project.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {!loading && reports.length === 0 && (
          <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
            No reports found.
          </div>
        )}

        {loading && (
          <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
            Loading reports…
          </div>
        )}
      </div>
    </div>
  );
};

export default ReportsPage;