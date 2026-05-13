import { supabase } from "@/integrations/supabase/client";

type AuditPayload = {
  tenant_id?: string | null;
  user_id?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  description: string;
  metadata?: Record<string, any>;
};

export const createAuditLog = async ({
  tenant_id = null,
  user_id = null,
  action,
  entity_type,
  entity_id = null,
  description,
  metadata = {},
}: AuditPayload) => {
  try {
    await (supabase as any).from("activity_logs").insert({
      tenant_id,
      user_id,
      action,
      entity_type,
      entity_id,
      description,
      metadata,
    });
  } catch (error) {
    console.error("Audit log failed:", error);
  }
};
