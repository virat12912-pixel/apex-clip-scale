import { useState } from "react";
import { AppLayout } from "@/components/app/AppLayout";
import { useAuth } from "@/hooks/useAuth";
import type { AppRole } from "@/lib/roles";
import { useChangeUserRole, useUpdateUserStatus } from "@/hooks/useAdminUsers";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PaginationControls } from "@/components/ui/PaginationControls";
import {
  pageRange,
  resolvePage,
  toPageResult,
  type PageParams,
  type PageResult,
} from "@/lib/pagination";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/ui/ErrorState";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Shield, Search, Users, Mail, Ban, CheckCircle, Trash2, MoreVertical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { providerLabel } from "@/lib/authProvider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const ALL_ROLES = [
  { value: "creator", label: "Creator" },
  { value: "brand", label: "Brand" },
  { value: "admin", label: "Admin" },
  { value: "client_admin", label: "Client Admin" },
  { value: "client_manager", label: "Client Manager" },
  { value: "client_viewer", label: "Client Viewer" },
  { value: "clipper", label: "Clipper" },
  { value: "platform_admin", label: "Platform Admin" },
];

interface UserWithRole {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  is_banned: boolean;
  created_at: string;
  role: string;
  /** How the account was created: 'discord' | 'google' | 'email'. The admin sees this as a badge next to the name. */
  auth_provider: string | null;
}

// I-DB-04: server-side pagination + search + role filter. The old
// version fetched ALL profiles and ALL roles and filtered in the
// browser — PostgREST silently caps at 1,000 rows, so the list could
// pass as complete while hiding users.
function useAllUsersWithRoles(params?: PageParams & { search?: string; role?: string }) {
  const { role } = useAuth();
  const { page, pageSize } = resolvePage(params);
  const search = (params?.search ?? "").trim();
  const filterRole = params?.role && params.role !== "all" ? params.role : undefined;

  return useQuery<PageResult<UserWithRole>>({
    queryKey: ["admin_all_users_with_roles", page, pageSize, search, filterRole ?? "all"],
    queryFn: async () => {
      // Role filter: resolve the role to user ids first (user_roles is
      // small, but the filter must happen server-side, not in the browser).
      let roleUserIds: string[] | null = null;
      if (filterRole) {
        const { data: roleRows, error: roleError } = await supabase
          .from("user_roles")
          .select("user_id")
          .eq("role", filterRole as AppRole);
        if (roleError) throw roleError;
        roleUserIds = (roleRows || []).map((r) => r.user_id);
        if (roleUserIds.length === 0) {
          return toPageResult([], 0, page, pageSize);
        }
      }

      const { from, to } = pageRange(page, pageSize);
      let query = supabase
        .from("profiles")
        .select("id, email, full_name, avatar_url, is_banned, created_at, auth_provider", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(from, to);
      if (search) {
        const q = search.replace(/[%_,\\]/g, (c) => `\\${c}`);
        query = query.or(`email.ilike.%${q}%,full_name.ilike.%${q}%`);
      }
      if (roleUserIds) query = query.in("id", roleUserIds);
      const { data: profiles, error: profilesError, count } = await query;
      if (profilesError) throw profilesError;

      // Roles only for the users on this page.
      const ids = (profiles || []).map((p) => p.id);
      const roleMap = new Map<string, string>();
      if (ids.length > 0) {
        const { data: roles, error: rolesError } = await supabase
          .from("user_roles")
          .select("user_id, role")
          .in("user_id", ids);
        if (rolesError) throw rolesError;
        roles?.forEach((r) => roleMap.set(r.user_id, r.role));
      }

      const rows = (profiles || []).map((p) => ({
        ...p,
        role: roleMap.get(p.id) || "creator",
      })) as UserWithRole[];
      return toPageResult(rows, count ?? 0, page, pageSize);
    },
    enabled: role === "admin" || role === "platform_admin",
  });
}

const getRoleBadgeVariant = (role: string) => {
  switch (role) {
    case "admin":
    case "platform_admin":
      return "destructive";
    case "brand":
    case "client_admin":
      return "default";
    default:
      return "secondary";
  }
};

const AdminUsers = () => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState<string>("all");
  const { data, isLoading, isError, refetch } = useAllUsersWithRoles({ page, pageSize: 50, search, role: filterRole });
  const users = data?.rows ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const changeRole = useChangeUserRole();
  const updateUserStatus = useUpdateUserStatus();

  const [pendingChange, setPendingChange] = useState<{ userId: string; userName: string; currentRole: string; newRole: string } | null>(null);
  const [banDialog, setBanDialog] = useState<{ userId: string; userName: string; isBanned: boolean } | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{ userId: string; userName: string } | null>(null);

  // Search / role filter are server-side: changing them restarts at page 1.
  const changeSearch = (value: string) => {
    setSearch(value);
    setPage(0);
  };
  const changeFilterRole = (value: string) => {
    setFilterRole(value);
    setPage(0);
  };

  const handleRoleSelect = (userId: string, userName: string, currentRole: string, newRole: string) => {
    if (newRole === currentRole) return;
    setPendingChange({ userId, userName, currentRole, newRole });
  };

  const confirmRoleChange = async () => {
    if (!pendingChange) return;
    try {
      await changeRole.mutateAsync({ userId: pendingChange.userId, newRole: pendingChange.newRole });
      queryClient.invalidateQueries({ queryKey: ["admin_all_users_with_roles"] });
      toast({
        title: "Role updated",
        description: `${pendingChange.userName || "User"}'s role changed to ${pendingChange.newRole.replace(/_/g, " ")}`,
      });
    } catch (error) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Failed to change role", variant: "destructive" });
    } finally {
      setPendingChange(null);
    }
  };

  const handleBanToggle = async () => {
    if (!banDialog) return;
    try {
      await updateUserStatus.mutateAsync({
        userId: banDialog.userId,
        updates: { is_banned: !banDialog.isBanned },
        action: banDialog.isBanned ? "unban_user" : "ban_user",
      });
      queryClient.invalidateQueries({ queryKey: ["admin_all_users_with_roles"] });
      toast({ title: banDialog.isBanned ? "User unbanned" : "User banned" });
    } catch (error) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Failed to update user", variant: "destructive" });
    } finally {
      setBanDialog(null);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteDialog) return;
    try {
      const { error } = await supabase.functions.invoke("admin-update-user", {
        body: { user_id: deleteDialog.userId, action: "delete_user", updates: {} },
      });
      if (error) throw error;
      queryClient.invalidateQueries({ queryKey: ["admin_all_users_with_roles"] });
      toast({ title: "User deleted", description: `${deleteDialog.userName}'s account has been removed` });
    } catch (error) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Failed to delete user", variant: "destructive" });
    } finally {
      setDeleteDialog(null);
    }
  };

  return (
    <AppLayout title="User Management">
      <div className="space-y-6 page-enter">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold flex items-center gap-2">
              <Users className="h-5 w-5 sm:h-6 sm:w-6 text-primary" />
              User Management
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              {total} registered users • Manage roles, ban, or delete accounts
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by email or name..."
              aria-label="Search by email or name"
              value={search}
              onChange={(e) => changeSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={filterRole} onValueChange={changeFilterRole}>
            <SelectTrigger className="w-[140px] sm:w-[160px]">
              <Shield className="h-4 w-4 mr-1" />
              <SelectValue placeholder="Filter role" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Roles</SelectItem>
              {ALL_ROLES.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Users List */}
        {isError ? (
          <ErrorState
              title="Couldn't load users"
              message="The user list couldn't be loaded. Check your connection and try again."
              onRetry={() => void refetch()}
            />
        ) : isLoading ? (
          <div className="space-y-3">
            {Array(5).fill(0).map((_, i) => (
              <Skeleton key={i} className="h-16 rounded-xl" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="p-12 rounded-xl bg-card border border-border text-center text-muted-foreground">
            No users found
          </div>
        ) : (
          <>
          <div className="space-y-2">
            {users.map((user) => (
              <div
                key={user.id}
                className="flex items-center justify-between p-3 sm:p-4 rounded-xl bg-card/50 border border-border/30 hover:bg-card/80 transition-colors gap-2"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-gradient-primary flex items-center justify-center text-sm font-bold text-primary-foreground flex-shrink-0 overflow-hidden">
                    {user.avatar_url ? (
                      <img src={user.avatar_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      user.full_name?.charAt(0) || "?"
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm truncate">
                        {user.full_name || "Anonymous"}
                      </span>
                      {/* Admin sees the sign-in provider next to the name so
                          Discord/Google users are identifiable at a glance;
                          the email stays visible below (admin-only surface). */}
                      <Badge
                        variant={user.auth_provider === "discord" ? "secondary" : "outline"}
                        className="text-[10px] px-1.5 py-0 capitalize flex-shrink-0"
                      >
                        {providerLabel(user.auth_provider) ?? "Email"}
                      </Badge>
                      {user.is_banned && (
                        <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                          Banned
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground truncate">
                      <Mail className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">{user.email}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <Badge variant={getRoleBadgeVariant(user.role)} className="text-[10px] sm:text-xs capitalize hidden sm:inline-flex">
                    {user.role.replace(/_/g, " ")}
                  </Badge>
                  <Select
                    value={user.role}
                    onValueChange={(val) =>
                      handleRoleSelect(user.id, user.full_name || user.email, user.role, val)
                    }
                    disabled={changeRole.isPending}
                  >
                    <SelectTrigger className="h-11 w-[110px] sm:w-[140px] text-xs" aria-label="Change user role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ALL_ROLES.map((r) => (
                        <SelectItem key={r.value} value={r.value} className="text-xs">
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* Actions dropdown */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-11 w-11 flex-shrink-0" aria-label={`Actions for ${user.full_name || user.email}`}>
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => setBanDialog({ userId: user.id, userName: user.full_name || user.email, isBanned: user.is_banned })}
                      >
                        {user.is_banned ? (
                          <><CheckCircle className="h-4 w-4 mr-2 text-emerald-400" />Unban User</>
                        ) : (
                          <><Ban className="h-4 w-4 mr-2 text-amber-400" />Ban User</>
                        )}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => setDeleteDialog({ userId: user.id, userName: user.full_name || user.email })}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />Delete Account
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </div>
          <PaginationControls
            page={page}
            pageSize={50}
            total={total}
            totalPages={totalPages}
            onPageChange={setPage}
            label="users"
          />
          </>
        )}
      </div>

      {/* Role Change Confirmation */}
      <AlertDialog open={!!pendingChange} onOpenChange={(open) => !open && setPendingChange(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change User Role?</AlertDialogTitle>
            <AlertDialogDescription>
              Change <span className="font-medium text-foreground">{pendingChange?.userName}</span>'s role from{" "}
              <span className="font-medium text-foreground">{pendingChange?.currentRole?.replace(/_/g, " ")}</span> to{" "}
              <span className="font-medium text-primary">{pendingChange?.newRole?.replace(/_/g, " ")}</span>?
              This will immediately affect their access permissions.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRoleChange}>
              Confirm Change
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Ban/Unban Confirmation */}
      <AlertDialog open={!!banDialog} onOpenChange={(open) => !open && setBanDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{banDialog?.isBanned ? "Unban" : "Ban"} User?</AlertDialogTitle>
            <AlertDialogDescription>
              {banDialog?.isBanned
                ? `This will restore ${banDialog?.userName}'s access to the platform.`
                : `This will prevent ${banDialog?.userName} from logging in and submitting clips. Pending payouts will be blocked.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBanToggle}
              className={banDialog?.isBanned ? "" : "bg-destructive hover:bg-destructive/90"}
            >
              {banDialog?.isBanned ? "Unban User" : "Ban User"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteDialog} onOpenChange={(open) => !open && setDeleteDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete User Account?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete <span className="font-medium text-foreground">{deleteDialog?.userName}</span>'s account and all associated data. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteUser} className="bg-destructive hover:bg-destructive/90">
              Delete Account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
};

export default AdminUsers;