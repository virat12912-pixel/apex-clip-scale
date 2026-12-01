import React from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import { SmoothScroll } from "@/components/SmoothScroll";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { LAUNCH_ROLES, ADMIN_ROLES, CLIENT_ROLES } from "@/lib/roles";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import Campaigns from "./pages/Campaigns";
import CampaignDetail from "./pages/CampaignDetail";
import Launch from "./pages/Launch";
import Profile from "./pages/Profile";
import Earnings from "./pages/Earnings";
import MySubmissions from "./pages/MySubmissions";
import MySubmissionClips from "./pages/MySubmissionClips";
import SocialAccounts from "./pages/SocialAccounts";
import AdminDashboard from "./pages/AdminDashboard";
import AdminSubmissions from "./pages/AdminSubmissions";
import AdminCampaignSubmissions from "./pages/AdminCampaignSubmissions";
import AdminUserSubmissions from "./pages/AdminUserSubmissions";
import AdminPayouts from "./pages/AdminPayouts";
import AdminCampaignPayouts from "./pages/AdminCampaignPayouts";
import AdminUserDetail from "./pages/AdminUserDetail";
import AdminBrands from "./pages/AdminBrands";
import AdminSocialAccounts from "./pages/AdminSocialAccounts";
import AdminUsers from "./pages/AdminUsers";
import AdminBalances from "./pages/AdminBalances";
import AdminAssignCampaign from "./pages/AdminAssignCampaign";
import ClientDashboard from "./pages/ClientDashboard";
import ClientSubmissions from "./pages/ClientSubmissions";
import ClientCampaignSubmissions from "./pages/ClientCampaignSubmissions";
import ClientUserSubmissions from "./pages/ClientUserSubmissions";
import BrandApplication from "./pages/BrandApplication";
import ResetPassword from "./pages/ResetPassword";
import Settings from "./pages/Settings";
import AdminFinalReviews from "./pages/AdminFinalReviews";
import NotFound from "./pages/NotFound";
import Terms from "./pages/Terms";
import Privacy from "./pages/Privacy";
import Contact from "./pages/Contact";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <SmoothScroll />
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
            <Route path="/launch" element={
              <ProtectedRoute allowedRoles={LAUNCH_ROLES}>
                <Launch />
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
            <Route path="/admin/balances" element={
              <ProtectedRoute allowedRoles={ADMIN_ROLES}>
                <AdminBalances />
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
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
