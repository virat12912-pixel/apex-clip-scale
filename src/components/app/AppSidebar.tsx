import { LayoutDashboard, Search, Rocket, User, DollarSign, LogOut, Shield, Settings, Building2, FileText, Wallet, Smartphone, Users, BarChart3, Crown, Link2, Monitor } from "lucide-react";
import logo from "@/assets/logo.png";
import { NavLink } from "@/components/NavLink";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarHeader, SidebarFooter, useSidebar } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useNavigate } from "react-router-dom";
import { sidebarSubtitle, providerLabel } from "@/lib/authProvider";
import { ClipperTierBadge } from "@/components/dashboard/ClipperTierBadge";
import { isClipperRole, isClientRole, hasAdminAccess } from "@/lib/roles";

export function AppSidebar() {
  const { state } = useSidebar();
  const { profile, role, signOut } = useAuth();
  const navigate = useNavigate();
  const isCollapsed = state === "collapsed";

  // Role -> nav mapping lives in src/lib/roles.ts (H-30) so the sidebar
  // cannot drift from the route guards in src/App.tsx again.
  const isClient = isClientRole(role);
  const homeUrl = isClient ? "/client" : "/dashboard";

  const mainNavItems = isClient ? [
    { title: "Client Dashboard", url: "/client", icon: Monitor },
    { title: "Manage Submissions", url: "/client/submissions", icon: FileText },
  ] : [
    { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
    { title: "Browse Campaigns", url: "/campaigns", icon: Search },
  ];

  const accountNavItems = isClient ? [
    { title: "My Profile", url: "/profile", icon: User },
    { title: "Settings", url: "/settings", icon: Settings },
  ] : [
    { title: "My Profile", url: "/profile", icon: User },
    { title: "My Submissions", url: "/my-submissions", icon: FileText },
    { title: "Earnings", url: "/earnings", icon: DollarSign },
    { title: "Social Accounts", url: "/social-accounts", icon: Smartphone },
    { title: "Settings", url: "/settings", icon: Settings },
  ];

  const adminNavItems = hasAdminAccess(role) ? [
    { title: "Admin Panel", url: "/admin", icon: Shield },
    { title: "Create Campaign", url: "/admin/create-campaign", icon: Rocket },
    { title: "Submissions", url: "/admin/submissions", icon: FileText },
    { title: "Final Reviews", url: "/admin/final-reviews", icon: FileText },
    { title: "Payouts", url: "/admin/payouts", icon: Wallet },
    { title: "Brand Applications", url: "/admin/brands", icon: Building2 },
    { title: "Verify Accounts", url: "/admin/social-accounts", icon: Users },
    { title: "Manage Users", url: "/admin/users", icon: Crown },
    { title: "Assign Campaigns", url: "/admin/assign-campaigns", icon: Link2 },
  ] : [];

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  return (
    <Sidebar className="border-r border-border/50 bg-card/40 backdrop-blur-xl">
      {/* Gradient top accent line */}
      <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-primary opacity-60" />
      
      <SidebarHeader className="p-4 border-b border-border/50">
        <NavLink to={homeUrl} className="flex items-center gap-2.5 group">
          <img src={logo} alt="Amplify" className="w-10 h-10 rounded-xl transition-all duration-300 group-hover:scale-110" />
          {!isCollapsed && (
            <span className="font-display font-bold text-xl tracking-tight">Amplify</span>
          )}
        </NavLink>
      </SidebarHeader>

      <SidebarContent className="px-2 py-4">
        <SidebarGroup>
          <SidebarGroupLabel className="text-muted-foreground/60 text-[10px] uppercase tracking-[0.15em] mb-2 font-medium">
            {!isCollapsed && "Main"}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="space-y-0.5">
              {mainNavItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild>
                    <NavLink 
                      to={item.url} 
                      className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-muted-foreground hover:bg-primary/5 hover:text-foreground transition-all duration-200 group relative" 
                      activeClassName="bg-primary/10 text-primary border-l-2 border-primary"
                    >
                      <item.icon className="h-[18px] w-[18px] flex-shrink-0 transition-all duration-200 group-hover:scale-110 group-hover:text-primary" />
                      {!isCollapsed && <span className="text-sm">{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="mt-6">
          <SidebarGroupLabel className="text-muted-foreground/60 text-[10px] uppercase tracking-[0.15em] mb-2 font-medium">
            {!isCollapsed && "Account"}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="space-y-0.5">
              {accountNavItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild>
                    <NavLink 
                      to={item.url} 
                      className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-muted-foreground hover:bg-primary/5 hover:text-foreground transition-all duration-200 group relative" 
                      activeClassName="bg-primary/10 text-primary border-l-2 border-primary"
                    >
                      <item.icon className="h-[18px] w-[18px] flex-shrink-0 transition-all duration-200 group-hover:scale-110 group-hover:text-primary" />
                      {!isCollapsed && <span className="text-sm">{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {adminNavItems.length > 0 && (
          <SidebarGroup className="mt-6">
            <SidebarGroupLabel className="text-muted-foreground/60 text-[10px] uppercase tracking-[0.15em] mb-2 font-medium">
              {!isCollapsed && "Admin"}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="space-y-0.5">
                {adminNavItems.map((item) => (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild>
                      <NavLink 
                        to={item.url} 
                        className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-muted-foreground hover:bg-primary/5 hover:text-foreground transition-all duration-200 group relative" 
                        activeClassName="bg-primary/10 text-primary border-l-2 border-primary"
                      >
                        <item.icon className="h-[18px] w-[18px] flex-shrink-0 transition-all duration-200 group-hover:scale-110 group-hover:text-primary" />
                        {!isCollapsed && <span className="text-sm">{item.title}</span>}
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter className="p-4 border-t border-border/50">
        {/* M-22: the profile block links to /profile instead of looking
            clickable and doing nothing. */}
        <NavLink to="/profile" className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-primary/5 transition-all duration-200 cursor-pointer group">
          <div className="w-10 h-10 rounded-xl bg-gradient-primary flex items-center justify-center text-sm font-bold text-primary-foreground shadow-lg shadow-primary/20 transition-all duration-300 group-hover:shadow-primary/40 group-hover:scale-105">
            {profile?.full_name?.charAt(0) || "U"}
          </div>
          {!isCollapsed && (
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                {/* U-MED-04: truncated name/email expose the full value
                    on hover — the sidebar is the only place it shows. */}
                <span className="text-sm font-semibold truncate" title={profile?.full_name || "User"}>{profile?.full_name || "User"}</span>
                {isClipperRole(role) && (
                  <ClipperTierBadge tier={profile?.clipper_tier || "standard"} size="sm" showLabel={false} />
                )}
              </div>
              {/* Discord/Google users never typed their email in — the
                  provider handed it over — so the subtitle shows the
                  provider label, never the email (see src/lib/authProvider.ts).
                  Email users keep seeing their email. */}
              <div
                className="text-xs text-muted-foreground/60 truncate"
                title={providerLabel(profile?.auth_provider) ? `Signed in with ${providerLabel(profile?.auth_provider)}` : profile?.email || ""}
              >
                {sidebarSubtitle(profile?.auth_provider, profile?.email)}
              </div>
            </div>
          )}
        </NavLink>
        {isCollapsed ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={handleSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="w-full mt-2 text-muted-foreground/70 hover:text-destructive hover:bg-destructive/10 transition-all duration-200 rounded-lg"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            className="w-full mt-2 justify-start text-muted-foreground/70 hover:text-destructive hover:bg-destructive/10 transition-all duration-200 rounded-lg group"
          >
            <LogOut className="h-4 w-4 mr-2 transition-transform duration-200 group-hover:scale-110" />Sign Out
          </Button>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}

export default AppSidebar;
