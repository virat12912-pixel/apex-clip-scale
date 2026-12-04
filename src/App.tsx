import React, { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import { SmoothScroll } from "@/components/SmoothScroll";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ADMIN_ROLES, CLIENT_ROLES } from "@/lib/roles";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import Campaigns from "./pages/Campaigns";
import CampaignDetail from "./pages/CampaignDetail";
import Profile from "./pages/Profile";
import Earnings from "./pages/Earnings";
import MySubmissions from "./pages/MySubmissions";
import MySubmissionClips from "./pages/MySubmissionClips";
import SocialAccounts from "./pages/SocialAccounts";
import ClientDashboard from "./pages/ClientDashboard";
import ClientSubmissions from "./pages/ClientSubmissions";
import ClientCampaignSubmissions from "./pages/ClientCampaignSubmissions";
import ClientUserSubmissions from "./pages/ClientUserSubmissions";
import BrandApplication from "./pages/BrandApplication";
import ResetPassword from "./pages/ResetPassword";
import Settings from "./pages/Settings";
import NotFound from "./pages/NotFound";
import Terms from "./pages/Terms";
import Privacy from "./pages/Privacy";
import Contact from "./pages/Contact";

// L-3 (fix model): code-split the admin routes (React.lazy) — the admin
// pages are a large share of the bundle and only admins ever visit them.
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminSubmissions = lazy(() => import("./pages/AdminSubmissions"));
const AdminCampaignSubmissions = lazy(() => import("./pages/AdminCampaignSubmissions"));
const AdminUserSubmissions = lazy(() => import("./pages/AdminUserSubmissions"));
const AdminCampaignPayouts = lazy(() => import("./pages/AdminCampaignPayouts"));
const AdminUserDetail = lazy(() => import("./pages/AdminUserDetail"));
const AdminBrands = lazy(() => import("./pages/AdminBrands"));
const AdminSocialAccounts = lazy(() => import("./pages/AdminSocialAccounts"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const AdminCreateCampaign = lazy(() => import("./pages/AdminCreateCampaign"));
const AdminAssignCampaign = lazy(() => import("./pages/AdminAssignCampaign"));
const AdminFinalReviews = lazy(() => import("./pages/AdminFinalReviews"));
const AdminEditCampaign = lazy(() => import("./pages/AdminEditCampaign"));

// F-26/L-4 (fix model): sensible defaults — data stays fresh for 30s
// instead of refetching on every mount, failed queries retry twice with
// backoff (not 3x hammering), and refetch-on-window-focus is off so
// switching tabs does not re-fire every query.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

const App = () => (
  <ErrorBoundary>
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        {/* P1-6: Radix is the only toast system — the Sonner mount was
            removed here and src/components/ui/sonner.tsx deleted. */}
        <Toaster />
        <BrowserRouter>
          <SmoothScroll />
          {/* B-ADMIN-04 (fix model): the lazy admin chunks used to load
              behind `fallback={null}` — a blank black screen for 5–20s
              on a slow connection, with no spinner and no way to tell
              the page was loading at all. Every lazy route now shows a
              loading state instead of nothing. */}
          <Suspense
            fallback={
              <div className="min-h-screen bg-background flex items-center justify-center">
                <div className="flex flex-col items-center gap-4">
                  <div className="w-10 h-10 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
                  <p className="text-muted-foreground">Loading…</p>
                </div>
              </div>
            }
          >
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/index" element={<Navigate to="/" replace />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/brand-application" element={
              <ProtectedRoute>
                <BrandApplication />
              </ProtectedRoute>
            } />
            <Route path="/dashboard" element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            } />
            <Route path="/campaigns" element={
              <ProtectedRoute>
                <Campaigns />
              </ProtectedRoute>
            } />
            <Route path="/campaigns/:id" element={
              <ProtectedRoute>
                <CampaignDetail />
              </ProtectedRoute>
            } />
            <Route path="/profile" element={
              <ProtectedRoute>
                <Profile />
              </ProtectedRoute>
            } />
            <Route path="/earnings" element={
              <ProtectedRoute>
                <Earnings />
              </ProtectedRoute>
            } />
            <Route path="/my-submissions" element={
              <ProtectedRoute>
                <MySubmissions />
              </ProtectedRoute>
            } />
            <Route path="/my-submissions/:campaignId" element={
              <ProtectedRoute>
                <MySubmissionClips />
              </ProtectedRoute>
            } />
            <Route path="/social-accounts" element={
              <ProtectedRoute>
                <SocialAccounts />
              </ProtectedRoute>
            } />
            <Route path="/settings" element={
              <ProtectedRoute>
                <Settings />
              </ProtectedRoute>
            } />
            <Route path="/admin" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminDashboard />
              </ProtectedRoute>
            } />
            <Route path="/admin/submissions" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminSubmissions />
              </ProtectedRoute>
            } />
            <Route path="/admin/submissions/:campaignId" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminCampaignSubmissions />
              </ProtectedRoute>
            } />
            <Route path="/admin/submissions/:campaignId/user/:userId" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminUserSubmissions />
              </ProtectedRoute>
            } />
            <Route path="/admin/payouts" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminCampaignPayouts />
              </ProtectedRoute>
            } />
            <Route path="/admin/payouts/campaign/:campaignId" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminCampaignPayouts />
              </ProtectedRoute>
            } />
            <Route path="/admin/payouts/campaign/:campaignId/user/:userId" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminUserDetail />
              </ProtectedRoute>
            } />
            <Route path="/admin/brands" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminBrands />
              </ProtectedRoute>
            } />
            <Route path="/admin/social-accounts" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminSocialAccounts />
              </ProtectedRoute>
            } />
            <Route path="/admin/users" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminUsers />
              </ProtectedRoute>
            } />
            <Route path="/admin/create-campaign" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminCreateCampaign />
              </ProtectedRoute>
            } />
            <Route path="/admin/edit-campaign/:id" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminEditCampaign />
              </ProtectedRoute>
            } />
            <Route path="/admin/assign-campaigns" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminAssignCampaign />
              </ProtectedRoute>
            } />
            <Route path="/admin/final-reviews" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminFinalReviews />
              </ProtectedRoute>
            } />
            <Route path="/client" element={
              <ProtectedRoute allowedRoles={CLIENT_ROLES}>
                <ClientDashboard />
              </ProtectedRoute>
            } />
            <Route path="/client/submissions" element={
              <ProtectedRoute allowedRoles={CLIENT_ROLES}>
                <ClientSubmissions />
              </ProtectedRoute>
            } />
            <Route path="/client/submissions/:campaignId" element={
              <ProtectedRoute allowedRoles={CLIENT_ROLES}>
                <ClientCampaignSubmissions />
              </ProtectedRoute>
            } />
            <Route path="/client/submissions/:campaignId/user/:userId" element={
              <ProtectedRoute allowedRoles={CLIENT_ROLES}>
                <ClientUserSubmissions />
              </ProtectedRoute>
            } />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
