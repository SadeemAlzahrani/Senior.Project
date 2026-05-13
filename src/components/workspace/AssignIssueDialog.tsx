import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issueId: string | null;
  onAssigned: () => void;
}

const AssignIssueDialog = ({
  open,
  onOpenChange,
  issueId,
  onAssigned,
}: Props) => {
  const { t } = useTranslation();
  const { user } = useAuth();

  const [users, setUsers] = useState<{ id: string; full_name: string }[]>([]);
  const [assignee, setAssignee] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isManager =
    user?.role === "project_manager" || user?.role === "super_admin";

  useEffect(() => {
    if (!open || !user?.id) return;

    const load = async () => {
      if (!isManager) {
        toast.error("Only project managers can assign issues.");
        onOpenChange(false);
        return;
      }

      let q = supabase
        .from("users")
        .select("id, full_name")
        .eq("is_active", true)
        .eq("role", "project_engineer");

      if (user.role !== "super_admin" && user.companyId) {
        q = q.eq("company_id", user.companyId);
      }

      const { data, error } = await q;

      if (error) {
        toast.error(error.message);
        return;
      }

      setUsers(data ?? []);
    };

    void load();
  }, [open, user, isManager, onOpenChange]);

  const onSubmit = async () => {
    if (!isManager) {
      toast.error("Only project managers can assign issues.");
      return;
    }

    if (!issueId || !assignee) {
      toast.error("Choose an assignee.");
      return;
    }

    setSubmitting(true);

    try {
      const { data: issue, error: readError } = await (
        supabase.from("issues") as any
      )
        .select("feedback_id, issue_approved, reassignment_status")
        .eq("feedback_id", issueId)
        .maybeSingle();

      if (readError) throw readError;

      if (!issue) {
        throw new Error("Issue record was not found.");
      }

      if (!issue.issue_approved) {
        toast.error("Approve the issue first before assigning it.");
        return;
      }

      const { error: updateError } = await (supabase.from("issues") as any)
        .update({
          assigned_to: assignee,
          assigned_engineer: assignee,
          issue_status: "assigned",
          reassignment_status: "none",
          reassignment_reason: null,
        })
        .eq("feedback_id", issueId);

      if (updateError) throw updateError;

      toast.success("Issue assigned.");
      setAssignee("");
      onOpenChange(false);
      onAssigned();
    } catch (err) {
      toast.error((err as Error).message || "Failed to assign.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        onOpenChange(value);
        if (!value) setAssignee("");
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("issues.assignTo")}</DialogTitle>
          <DialogDescription>
            Pick a project engineer to own this approved issue.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label>Assignee</Label>

          <Select value={assignee} onValueChange={setAssignee}>
            <SelectTrigger>
              <SelectValue placeholder="Select engineer" />
            </SelectTrigger>

            <SelectContent>
              {users.length === 0 ? (
                <div className="px-3 py-2 text-sm text-muted-foreground">
                  No active project engineers found.
                </div>
              ) : (
                users.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.full_name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {t("common.cancel")}
          </Button>

          <Button
            onClick={onSubmit}
            disabled={submitting || !assignee}
            className="bg-gradient-accent text-accent-foreground border-0"
          >
            {submitting && <Loader2 className="h-4 w-4 me-2 animate-spin" />}
            {t("issues.assignTo")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AssignIssueDialog;