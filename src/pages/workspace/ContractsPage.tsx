import { useCallback, useEffect, useState } from "react";
import { Upload, FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import PageHeader from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/permissions";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import UploadContractDialog from "@/components/workspace/UploadContractDialog";
import { useNavigate } from "react-router-dom";

interface Contract {
  id: string;
  contract_title: string | null;
  uploaded_at: string | null;
  project_id: string;
  file_url: string | null;
  completeness_score: number | null;
  ai_analysis: any;
  projectName?: string;
}

const ContractsPage = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const canUpload = can(user?.role, "uploadContract");
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadOpen, setUploadOpen] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    let projQ = supabase.from("projects").select("id, project_name");
    if (user.role !== "super_admin" && user.companyId) projQ = projQ.eq("company_id", user.companyId);
    const { data: projects } = await projQ;
    const projectIds = (projects ?? []).map((p) => p.id);
    const projectMap = new Map((projects ?? []).map((p) => [p.id, p.project_name]));
    if (!projectIds.length) { setContracts([]); setLoading(false); return; }

    const { data } = await supabase.from("contracts")
      .select("id, contract_title, uploaded_at, project_id, file_url, completeness_score, ai_analysis")      .in("project_id", projectIds)
      .order("uploaded_at", { ascending: false });

    setContracts(
  ((data ?? []) as any[]).map((c) => ({
    ...c,
    projectName: projectMap.get(c.project_id) ?? "—",
  }))
);
    setLoading(false);
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const handleView = async (c: Contract) => {
    if (!c.file_url) { toast.info("No file attached to this contract."); return; }
    const { data, error } = await supabase.storage.from("contracts").createSignedUrl(c.file_url, 60);
    if (error || !data) { toast.error("Could not generate download link."); return; }
    window.open(data.signedUrl, "_blank");
  };

  const handleDelete = async (c: Contract) => {
  const confirmDelete = window.confirm(
    `Are you sure you want to delete "${c.contract_title}"?`
  );

  if (!confirmDelete) return;

  try {
    if (c.file_url) {
      await supabase.storage
        .from("contracts")
        .remove([c.file_url]);
    }

    const { error } = await supabase
      .from("contracts")
      .delete()
      .eq("id", c.id);

    if (error) throw error;

    toast.success("Contract deleted successfully.");
    await load();
  } catch (err) {
    toast.error((err as Error).message || "Failed to delete contract.");
  }
};

  const statusKey = (s: string | null) =>
    s === "analyzed" ? "contracts.analyzed" :
    s === "analyzing" ? "contracts.analyzing" : "contracts.queued";

  const statusStyle = (s: string | null) =>
    s === "analyzed" ? "bg-success/15 text-success" :
    s === "analyzing" ? "bg-accent-soft text-accent" :
    "bg-muted text-muted-foreground";

    
  return (
    <div>
      <PageHeader
        eyebrow={t("common.workspace")}
        title={t("contracts.title")}
        description={t("contracts.subtitle")}
        actions={canUpload && (
          <Button onClick={() => setUploadOpen(true)} className="rounded-full bg-gradient-accent text-accent-foreground border-0 shadow-card">
            <Upload className="h-4 w-4 me-1.5" /> {t("contracts.uploadContract")}
          </Button>
        )}
      />

      <div className="bg-card border border-border rounded-2xl shadow-card overflow-hidden">
        <ul className="divide-y divide-border">
          {contracts.map((c) => (
            <li key={c.id} className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-secondary/30 transition-smooth">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-medium truncate">{c.contract_title}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {c.projectName} · {c.uploaded_at ? new Date(c.uploaded_at).toLocaleDateString() : "—"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4 shrink-0">

  <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-success/15 text-success">
    Analyzed
  </span>

  <Button
    variant="ghost"
    size="sm"
    className="rounded-full"
    onClick={() => navigate(`/workspace/contracts/${c.id}`)}
  >
    View Analysis
  </Button>
  <Button
  variant="destructive"
  size="sm"
  className="rounded-full"
  onClick={() => handleDelete(c)}
>
  Delete
</Button>

</div>
            </li>
          ))}
          {!loading && contracts.length === 0 && (
            <li className="px-6 py-12 text-center text-sm text-muted-foreground">No contracts uploaded yet.</li>
          )}
          {loading && (
            <li className="px-6 py-12 text-center text-sm text-muted-foreground">Loading…</li>
          )}
        </ul>
      </div>

      <UploadContractDialog open={uploadOpen} onOpenChange={setUploadOpen} onUploaded={load} />
    </div>
  );
};

export default ContractsPage;