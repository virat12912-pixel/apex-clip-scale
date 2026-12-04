import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "./AppSidebar";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Menu } from "lucide-react";
import { cn } from "@/lib/utils";

interface AppLayoutProps {
  children: React.ReactNode;
  title?: string;
  /** Blueprint background-engine atmosphere for this page, e.g.
   * "bg-glow-dashboard" / "bg-glow-earnings" / "bg-glow-settings".
   * Apply one only, never stack; pages without one get the plain canvas. */
  atmosphere?: string;
}

export function AppLayout({ children, title, atmosphere }: AppLayoutProps) {
  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full bg-background">
        <AppSidebar />

        <div className="flex-1 flex flex-col min-w-0">
          {/* Top bar — solid raised bar with a line bottom edge.
              Opaque on purpose: scrolling content must never show through. */}
          <header className="h-16 border-b border-line bg-raised flex items-center justify-between px-4 lg:px-8 sticky top-0 z-40">
            <div className="flex items-center gap-4">
              <SidebarTrigger className="lg:hidden hover:bg-white/10 transition-all duration-200 rounded-lg p-2">
                <Menu className="h-5 w-5" />
              </SidebarTrigger>
              {title && (
                <h1 className="text-xl font-display font-bold tracking-tight">{title}</h1>
              )}
            </div>
            <div className="flex items-center gap-2">
              <NotificationBell />
            </div>
          </header>

          {/* Main content — shared container so every app page caps at the
              same width on wide screens. */}
          <main className={cn("flex-1 overflow-auto page-enter", atmosphere)}>
            <div className="mx-auto w-full content-app p-4 lg:p-8">
              {children}
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

export default AppLayout;
