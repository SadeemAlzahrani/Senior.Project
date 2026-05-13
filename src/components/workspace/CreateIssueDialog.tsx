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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  onCreated: () => void | Promise<void>;
}

interface ExistingFeedback {
  id: string;
  feedback_text: string | null;
  recurring_count: number | null;
}

const CreateIssueDialog = ({ open, onOpenChange, onCreated }: Props) => {
  const { t } = useTranslation();
  const { user } = useAuth();

  const [projects, setProjects] = useState<
    { id: string; project_name: string }[]
  >([]);

  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    issue_title: "",
    issue_description: "",
    project_id: "",
  });

  useEffect(() => {
    if (!open || !user) return;

    const load = async () => {
      let q = supabase.from("projects").select("id, project_name");

      if (user.role !== "super_admin" && user.companyId) {
        q = q.eq("company_id", user.companyId);
      }

      const { data, error } = await q;

      if (error) {
        toast.error(error.message);
        return;
      }

      setProjects(data ?? []);

      if (data && data.length && !form.project_id) {
        setForm((f) => ({
          ...f,
          project_id: data[0].id,
        }));
      }
    };

    void load();
  }, [open, user, form.project_id]);

  const resetForm = () => {
    setForm((f) => ({
      issue_title: "",
      issue_description: "",
      project_id: f.project_id,
    }));
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user) {
      toast.error("You must be logged in.");
      return;
    }

    if (!form.issue_title || !form.project_id) {
      toast.error("Title and project are required.");
      return;
    }

    setSubmitting(true);

    try {
      const newFeedbackText = `${form.issue_title}\n\n${form.issue_description}`;

      const { data: existingFeedback, error: existingError } = await supabase
        .from("feedback")
        .select("id, feedback_text, recurring_count")
        .eq("project_id", form.project_id)
        .order("display_updated_at", { ascending: false });

      if (existingError) throw existingError;

      const response = await fetch("http://127.0.0.1:5000/api/analyze-feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          project_id: form.project_id,
          title: form.issue_title,
          description: form.issue_description,
        }),
      });

      const result = await response.json();

      if (!result.success) {
        throw new Error(result.error || "Feedback AI failed.");
      }

      const aiAnalysis = result.analysis;

      const duplicateResponse = await fetch(
        "http://127.0.0.1:5000/api/check-duplicate-feedback",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            new_feedback: newFeedbackText,
            existing_feedback: existingFeedback ?? [],
          }),
        }
      );

      const duplicateResult = await duplicateResponse.json();

      if (!duplicateResult.success) {
        throw new Error(duplicateResult.error || "Duplicate check failed.");
      }

      if (duplicateResult.is_duplicate && duplicateResult.matched_issue_id) {
        const feedbackList = (existingFeedback ??
          []) as unknown as ExistingFeedback[];

        const matched = feedbackList.find(
          (item) => item.id === duplicateResult.matched_issue_id
        );

        const currentRecurringCount = Number(matched?.recurring_count ?? 0);
        const newRecurringCount = currentRecurringCount + 1;

        const updatedAiAnalysis = {
          ...aiAnalysis,
          recurring: true,
          recurring_count: newRecurringCount,
        };

        const { error: updateFeedbackError } = await (
          supabase.from("feedback") as any
        )
          .update({
            recurring_count: newRecurringCount,
            last_reported_at: new Date().toISOString(),
            display_updated_at: new Date().toISOString(),
            ai_analysis: updatedAiAnalysis,
            priority: aiAnalysis?.priority ?? null,
            category: aiAnalysis?.category ?? null,
            ai_status: "analyzed",
          })
          .eq("id", duplicateResult.matched_issue_id);

        if (updateFeedbackError) throw updateFeedbackError;

        toast.success("Recurring issue detected. Existing issue updated.");

        resetForm();
        onOpenChange(false);
        await onCreated();
        return;
      }

      const { data: insertedFeedback, error: feedbackInsertError } = await (
        supabase.from("feedback") as any
      )
        .insert({
          project_id: form.project_id,
          submitted_by: user.id,
          feedback_text: newFeedbackText,
          priority: aiAnalysis?.priority ?? null,
          category: aiAnalysis?.category ?? null,
          ai_analysis: aiAnalysis,
          ai_status: "analyzed",
          recurring_count: 0,
          last_reported_at: null,
          display_updated_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        })
        .select("id")
        .single();

      if (feedbackInsertError) throw feedbackInsertError;

      const feedbackId = insertedFeedback?.id;

      if (!feedbackId) {
        throw new Error("Feedback was created, but feedback ID was not returned.");
      }

      const { error: issueInsertError } = await (
        supabase.from("issues") as any
      ).insert({
        project_id: form.project_id,
        feedback_id: feedbackId,
        assigned_engineer: null,
        assigned_to: null,
        severity: aiAnalysis?.priority ?? null,
        issue_status: "pending_approval",
        issue_approved: false,
        reassignment_status: "none",
        reassignment_reason: null,
        created_at: new Date().toISOString(),
      });

      if (issueInsertError) throw issueInsertError;

      toast.success("Issue created and sent for manager approval.");

      resetForm();
      onOpenChange(false);
      await onCreated();
    } catch (err) {
      toast.error((err as Error).message || "Issue creation failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create issue</DialogTitle>
          <DialogDescription>
            Log a new compliance or quality issue. AI will analyze priority and
            category, then the manager will approve it.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={form.issue_title}
              onChange={(e) =>
                setForm({
                  ...form,
                  issue_title: e.target.value,
                })
              }
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="desc">Description</Label>
            <Textarea
              id="desc"
              value={form.issue_description}
              onChange={(e) =>
                setForm({
                  ...form,
                  issue_description: e.target.value,
                })
              }
              rows={4}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label>Project</Label>
            <Select
              value={form.project_id}
              onValueChange={(v) =>
                setForm({
                  ...form,
                  project_id: v,
                })
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Select project" />
              </SelectTrigger>

              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.project_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("common.cancel")}
            </Button>

            <Button
              type="submit"
              disabled={submitting || !projects.length}
              className="bg-gradient-accent text-accent-foreground border-0"
            >
              {submitting && <Loader2 className="h-4 w-4 me-2 animate-spin" />}
              {t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateIssueDialog;