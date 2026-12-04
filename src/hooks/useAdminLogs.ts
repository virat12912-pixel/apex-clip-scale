import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

export interface AdminLog {
  id: string;
  admin_id: string;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export function useAdminLogs(targetType?: string, targetId?: string) {
  const { role } = useAuth();

  return useQuery({
    queryKey: ["admin_logs", targetType, targetId],
    queryFn: async () => {
      let query = supabase
        .from("admin_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (targetType) {
        query = query.eq("target_type", targetType);
      }
      if (targetId) {
        query = query.eq("target_id", targetId);
      }

      const { data, error } = await query;

      if (error) throw error;
      return data as AdminLog[];
    },
    enabled: role === "admin",
  });
}

// A-OBS-04 / H-DB-02: the frontend insert path is gone. Admin-only
// PostgREST INSERT on admin_logs is revoked (only SECURITY DEFINER
// RPCs and service-role edge functions may write audit rows), so the
// old useCreateAdminLog mutation 403d on every call and its rows were
// silently lost. Callers that need an audit row must get it from the
// server side: admin-change-role / admin-update-user write their own
// rows, and campaign / brand-application / assignment changes are
// covered by DB audit triggers (migration 20261204040000).
