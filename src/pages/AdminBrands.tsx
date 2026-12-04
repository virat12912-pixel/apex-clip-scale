import { AppLayout } from "@/components/app/AppLayout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useAllBrandApplications, useUpdateBrandApplication } from "@/hooks/useBrandApplications";
import { CheckCircle, XCircle, Clock, Building2, Mail } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/ErrorState";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { format } from "date-fns";

const AdminBrands = () => {
  const { data: applications, isLoading, isError, refetch } = useAllBrandApplications();
  const updateApplication = useUpdateBrandApplication();
  const { toast } = useToast();
  // P2-12: Approve/Reject upgrades or refuses a brand role — confirm first.
  const [pendingAction, setPendingAction] = useState<{ id: string; userId: string; status: "approved" | "rejected"; company: string } | null>(null);

  const handleAction = async (
    id: string,
    userId: string,
    status: "approved" | "rejected"
  ) => {
    try {
      await updateApplication.mutateAsync({ id, status, user_id: userId });
      toast({
        title: `Application ${status}`,
        description:
          status === "approved"
            ? "User has been upgraded to brand role"
            : "Application has been rejected",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to update application",
        variant: "destructive",
      });
    }
  };

  const pendingApps = applications?.filter((a) => a.status === "pending") || [];
  const processedApps = applications?.filter((a) => a.status !== "pending") || [];

  return (
    <AppLayout title="Brand Applications">
      <div className="page-enter">
        {/* Page header */}
        <div className="page-header">
          <h1 className="page-header-title font-display">Brand Applications</h1>
          <p className="page-header-sub">Approve a brand to upgrade its account so it can launch campaigns. Rejection is final for that application.</p>
        </div>

        {isError ? (
          <ErrorState
            title="Couldn't load brand applications"
            message="Applications couldn't be loaded. Check your connection and try again."
            onRetry={() => void refetch()}
          />
        ) : (
        <>
        {/* Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8 stagger-enter">
          <div className="metric p-4 rounded-2xl bg-elevated border border-line hover:border-line-highlight hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
            <div className="metric-value text-primary">{pendingApps.length}</div>
            <div className="metric-label">Pending</div>
          </div>
          <div className="metric p-4 rounded-2xl bg-elevated border border-line hover:border-line-highlight hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
            <div className="metric-value text-emerald-400">
              {applications?.filter((a) => a.status === "approved").length || 0}
            </div>
            <div className="metric-label">Approved</div>
          </div>
          <div className="metric p-4 rounded-2xl bg-elevated border border-line hover:border-line-highlight hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
            <div className="metric-value text-red-400">
              {applications?.filter((a) => a.status === "rejected").length || 0}
            </div>
            <div className="metric-label">Rejected</div>
          </div>
        </div>

        {/* Pending Applications */}
        <div className="mb-8">
          <h2 className="text-lg font-display font-bold mb-4">Pending Applications</h2>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-32 rounded-2xl" />
              ))}
            </div>
          ) : pendingApps.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No pending applications"
              description="New brand applications will appear here for review."
              action={
                processedApps.length > 0
                  ? {
                      label: "View processed applications",
                      onClick: () => document.getElementById("processed-applications")?.scrollIntoView({ behavior: "smooth" }),
                    }
                  : undefined
              }
            />
          ) : (
            <div className="space-y-4 stagger-enter">
              {pendingApps.map((app) => (
                <div
                  key={app.id}
                  className="p-6 rounded-2xl bg-elevated border border-line hover:border-line-highlight hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-gradient-primary glow-primary-sm flex items-center justify-center">
                        <Building2 className="h-6 w-6 text-primary-foreground" />
                      </div>
                      <div>
                        <h3 className="font-display font-bold">{app.company_name}</h3>
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Mail className="h-3 w-3" />
                          {app.email}
                        </div>
                      </div>
                    </div>
                    <span className="status status-warning">
                      <span className="status-dot" />
                      Pending
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-raised border border-line-subtle mb-4">
                    <div className="text-sm text-muted-foreground mb-1">Campaign Goals</div>
                    <p className="text-sm">{app.campaign_goals}</p>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      Applied {format(new Date(app.created_at), "MMM d, yyyy")}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setPendingAction({ id: app.id, userId: app.user_id, status: "rejected", company: app.company_name })}
                        disabled={updateApplication.isPending}
                        className="text-red-400 hover:text-red-300 rounded-xl border-line"
                      >
                        <XCircle className="h-4 w-4 mr-1" />
                        Reject
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => setPendingAction({ id: app.id, userId: app.user_id, status: "approved", company: app.company_name })}
                        disabled={updateApplication.isPending}
                        className="bg-emerald-500 hover:bg-emerald-600 rounded-xl btn-shimmer"
                      >
                        <CheckCircle className="h-4 w-4 mr-1" />
                        Approve
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Processed Applications */}
        {processedApps.length > 0 && (
          <div id="processed-applications">
            <h2 className="text-lg font-display font-bold mb-4">Processed Applications</h2>
            <div className="space-y-3 stagger-enter">
              {processedApps.map((app) => (
                <div
                  key={app.id}
                  className="p-4 rounded-2xl bg-elevated border border-line flex items-center justify-between hover:border-line-highlight transition-all duration-300"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-2 rounded-xl ${
                        app.status === "approved"
                          ? "bg-emerald-500/10 text-emerald-400"
                          : "bg-red-500/10 text-red-400"
                      }`}
                    >
                      {app.status === "approved" ? (
                        <CheckCircle className="h-5 w-5" />
                      ) : (
                        <XCircle className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <div className="font-display font-bold">{app.company_name}</div>
                      <div className="text-sm text-muted-foreground">{app.email}</div>
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-lg text-xs capitalize backdrop-blur-sm ${
                      app.status === "approved"
                        ? "bg-emerald-500/10 text-emerald-400"
                        : "bg-red-500/10 text-red-400"
                    }`}
                  >
                    {app.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        </>
        )}
      </div>
      <AlertDialog open={pendingAction !== null} onOpenChange={(open) => { if (!open) setPendingAction(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingAction?.status === "approved" ? "Approve this brand application?" : "Reject this brand application?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingAction?.status === "approved"
                ? `"${pendingAction?.company}" will be upgraded to the brand role and can launch campaigns.`
                : `"${pendingAction?.company}" will be rejected and will not get the brand role.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = pendingAction;
                setPendingAction(null);
                if (action) void handleAction(action.id, action.userId, action.status);
              }}
              className={pendingAction?.status === "rejected" ? "bg-destructive hover:bg-destructive/90" : "bg-emerald-500 hover:bg-emerald-600"}
            >
              {pendingAction?.status === "approved" ? "Approve" : "Reject"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
};

export default AdminBrands;
