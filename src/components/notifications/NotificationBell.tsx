import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Check, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useNotifications, useUnreadCount, useMarkAsRead, useMarkAllAsRead } from "@/hooks/useNotifications";
import { destinationForNotification } from "@/lib/notifications";
import { ScrollArea } from "@/components/ui/scroll-area";
import { LoadingMark } from "@/components/ui/loading";
import { formatDistanceToNow } from "date-fns";

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  // F-15: the bell has loading/error states — a failed fetch no longer
  // renders as an empty "No notifications yet" dropdown.
  const { data: notifications, isLoading: notificationsLoading, isError, refetch } = useNotifications();
  const { data: unreadCount } = useUnreadCount();
  const markAsRead = useMarkAsRead();
  const markAllAsRead = useMarkAllAsRead();

  // B-BE-05 / B-BE-10: every notification type the server can send
  // gets an icon — including both spellings of the payout-reject type.
  // The RPC writes `payout_reject` while `create-notification`
  // validates `payout_rejected`, and the Bell previously had no
  // `payout_reject` case at all (default/broken icon). Unknown future
  // types still fall through to the default megaphone.
  const getTypeIcon = (type: string) => {
    switch (type) {
      case "submission_pending":
        return "📥";
      case "submission_approved":
        return "✅";
      case "submission_rejected":
        return "❌";
      case "final_submission_submitted":
        return "📝";
      case "final_submission_approved":
        return "✅";
      case "final_submission_rejected":
        return "❌";
      case "payout_requested":
        return "💸";
      case "payout_approved":
        return "💰";
      case "payout_reject":
      case "payout_rejected":
        return "🚫";
      case "payout_paid":
        return "💵";
      case "campaign_completed":
        return "🏁";
      case "account_verified":
        return "✓";
      default:
        return "📢";
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell className="h-5 w-5" />
          {(unreadCount || 0) > 0 && (
            <span className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-primary text-[10px] font-bold flex items-center justify-center text-primary-foreground">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h4 className="font-semibold">Notifications</h4>
          {(unreadCount || 0) > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => markAllAsRead.mutate()}
              className="text-xs"
            >
              <CheckCheck className="h-3 w-3 mr-1" />
              Mark all read
            </Button>
          )}
        </div>

        <ScrollArea className="h-[300px]">
          {notificationsLoading ? (
            <div className="loading-state py-8" role="status">
              <LoadingMark />
              <span>Loading notifications…</span>
            </div>
          ) : isError ? (
            <div className="p-8 text-center">
              <p className="text-sm text-muted-foreground mb-3">Couldn't load notifications.</p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>Try again</Button>
            </div>
          ) : !notifications || notifications.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <Bell className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">No notifications yet</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {notifications.map((notification) => (
                <div
                  key={notification.id}
                  className={`p-4 hover:bg-secondary/50 transition-colors cursor-pointer ${
                    !notification.read ? "bg-white/5" : ""
                  }`}
                  onClick={() => {
                    // F-15: clicking a notification navigates by type /
                    // related_id (e.g. a final-submission approval goes to
                    // /earnings) instead of only marking it read.
                    if (!notification.read) {
                      markAsRead.mutate(notification.id);
                    }
                    setOpen(false);
                    navigate(destinationForNotification(notification.type, notification.related_id));
                  }}
                >
                  <div className="flex items-start gap-3">
                    <span className="text-lg">{getTypeIcon(notification.type)}</span>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm ${!notification.read ? "font-medium" : ""}`}>
                        {notification.title}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                        {notification.message}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                      </p>
                    </div>
                    {!notification.read && (
                      <div className="w-2 h-2 rounded-full bg-primary flex-shrink-0 mt-1.5" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
