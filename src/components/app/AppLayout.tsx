import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "./AppSidebar";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Menu } from "lucide-react";

interface AppLayoutProps {
  children: React.ReactNode;
  title?: string;
}

/** v4 app shell — slim top bar, lime hairline, no gradients. */
export function AppLayout({ children, title }: AppLayoutProps) {
  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full bg-background">
        <AppSidebar />

        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 border-b border-border/60 bg-background/85 backdrop-blur-md flex items-center justify-between px-4 lg:px-8 sticky top-0 z-40">
            <div className="flex items-center gap-4">
              <SidebarTrigger className="lg:hidden hover:bg-primary/10 transition-all duration-200 rounded-sm p-2">
                <Menu className="h-5 w-5" />
              </SidebarTrigger>
              {title && (
                <h1 className="font-display text-xl font-semibold uppercase tracking-wide">
                  {title}
                </h1>
              )}
            </div>
            <div className="flex items-center gap-2">
              <NotificationBell />
            </div>
          </header>

          <main className="flex-1 p-4 lg:p-8 overflow-auto page-enter">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

export default AppLayout;
