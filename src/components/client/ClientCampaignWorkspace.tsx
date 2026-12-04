import { Link } from "react-router-dom";
import { useCampaignSubmissions, Submission } from "@/hooks/useSubmissions";
import { useCampaignAnalytics } from "@/hooks/useCampaignAnalytics";
import { Campaign, sumApprovedSpend } from "@/hooks/useCampaigns";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { ExecutiveKPICard } from "@/components/dashboard/ExecutiveKPICard";
import { ViewsChart } from "@/components/dashboard/ViewsChart";
import { Progress } from "@/components/ui/progress";
import { DollarSign, Eye, Film, TrendingUp, Target, Trophy, BarChart3, ExternalLink, Users, Wallet, ChevronRight } from "lucide-react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";

const formatNumber = (num: number) => {
  if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
  if (num >= 1000) return (num / 1000).toFixed(1) + "K";
  return num.toString();
};

// Blueprint metal ramp: titanium white / silver / graphite. The pie stays
// monochrome — never platform brand colours.
const PLATFORM_COLORS: Record<string, string> = {
  tiktok: "#E6E9EC",
  instagram: "#BFC4C9",
  youtube: "#777E85",
};

const PLATFORM_LABELS: Record<string, string> = {
  tiktok: "TikTok",
  instagram: "Reels",
  youtube: "Shorts",
};

type WorkspaceSubmission = Omit<Submission, "admin_notes">;

interface Props {
  campaignId: string;
  campaigns: Campaign[];
}

/** Foundation section head: eyebrow + title, shared by every workspace section. */
function SectionHead({ n, eyebrow, title, action }: { n: string; eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="type-eyebrow">{n} · {eyebrow}</p>
        <h3 className="type-section-title mt-1">{title}</h3>
      </div>
      {action}
    </div>
  );
}

/** Foundation empty state for a panel: dashed border, title, copy, one working action. */
function PanelEmpty({ icon: Icon, title, copy, actionLabel, actionHref }: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  copy: string;
  actionLabel?: string;
  actionHref?: string;
}) {
  return (
    <div className="empty-state">
      <Icon className="h-8 w-8 text-ink-muted" />
      <p className="empty-state-title">{title}</p>
      <p className="empty-state-copy">{copy}</p>
      {actionLabel && actionHref && (
        <Button asChild variant="outline" size="sm" className="mt-2 rounded-xl border-line">
          <Link to={actionHref}>{actionLabel}</Link>
        </Button>
      )}
    </div>
  );
}

function campaignStatusClass(status: string) {
  if (status === "active") return "status-success";
  if (status === "paused") return "status-warning";
  return "status-neutral";
}

function submissionStatusClass(status: string) {
  if (status === "approved" || status === "paid") return "status-success";
  if (status === "rejected") return "status-error";
  return "status-warning";
}

export function ClientCampaignWorkspace({ campaignId, campaigns }: Props) {
  const campaign = campaigns.find((c: Campaign) => c.id === campaignId);
  const { data: submissions, isLoading: subsLoading } = useCampaignSubmissions(campaignId);
  const { data: analyticsData } = useCampaignAnalytics(campaignId, 30);

  if (!campaign) return null;

  const totalBudget = Number(campaign.total_budget);
  // M-01: spent is the approved-only recompute, not the raw spent_budget
  // column (which can diverge from it).
  const spentBudget = sumApprovedSpend(submissions || []);
  const remaining = totalBudget - spentBudget;
  const budgetPct = totalBudget > 0 ? (spentBudget / totalBudget) * 100 : 0;

  const approvedSubs = (submissions || []).filter((s: WorkspaceSubmission) => s.status === "approved" || s.status === "paid");
  const totalViews = approvedSubs.reduce((sum: number, s: WorkspaceSubmission) => sum + (s.views || 0), 0);
  const totalClips = approvedSubs.length;
  const avgViewsPerClip = totalClips > 0 ? Math.round(totalViews / totalClips) : 0;
  const cpm = totalViews > 0 ? (spentBudget / totalViews) * 1000 : 0;

  // Best performing clip
  const bestClip = approvedSubs.length
    ? approvedSubs.reduce((best: WorkspaceSubmission, s: WorkspaceSubmission) => (s.views || 0) > (best.views || 0) ? s : best, approvedSubs[0])
    : null;

  // Platform breakdown (approved clips only — verified views)
  const platformMap = new Map<string, { views: number; clips: number; spend: number }>();
  for (const s of approvedSubs) {
    const p = s.platform || "unknown";
    const existing = platformMap.get(p) || { views: 0, clips: 0, spend: 0 };
    existing.views += s.views || 0;
    existing.clips += 1;
    existing.spend += Number(s.earnings || 0);
    platformMap.set(p, existing);
  }
  const platformData = Array.from(platformMap.entries()).map(([name, data]) => ({
    name: PLATFORM_LABELS[name] || name,
    value: data.views,
    clips: data.clips,
    spend: data.spend,
    cpm: data.views > 0 ? (data.spend / data.views) * 1000 : 0,
    color: PLATFORM_COLORS[name] || "hsl(var(--muted-foreground))",
  }));

  // Creator activity — grouped from the submissions already fetched, no extra
  // query. Views/earnings count approved clips only, so the numbers match the
  // verified totals above.
  const creatorMap = new Map<string, { name: string; email: string; clips: number; approvedClips: number; views: number; earnings: number }>();
  for (const s of submissions || []) {
    const id = s.creator_id;
    const existing = creatorMap.get(id) || {
      name: s.creator_profile?.full_name || "Anonymous",
      email: s.creator_profile?.email || "",
      clips: 0,
      approvedClips: 0,
      views: 0,
      earnings: 0,
    };
    existing.clips += 1;
    if (s.status === "approved" || s.status === "paid") {
      existing.approvedClips += 1;
      existing.views += s.views || 0;
      existing.earnings += Number(s.earnings || 0);
    }
    creatorMap.set(id, existing);
  }
  const topCreators = Array.from(creatorMap.entries())
    .map(([creatorId, data]) => ({ creatorId, ...data }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 5);

  const pendingCount = (submissions || []).filter((s) => s.status === "pending").length;

  return (
    <div className="space-y-10">
      {/* 03 · Campaign management */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="type-eyebrow">03 · Campaign management</p>
          <h3 className="type-section-title mt-1 truncate">{campaign.name}</h3>
          <span className={`status ${campaignStatusClass(campaign.status)} mt-2`}>
            <span className="status-dot" />
            <span className="capitalize">{campaign.status}</span>
          </span>
          {pendingCount > 0 && (
            <span className="status status-warning mt-2 ml-2">
              {pendingCount} awaiting review
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="rounded-xl border-line">
            <Link to={`/client/submissions/${campaignId}`}>Review submissions</Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="rounded-xl border-line">
            <Link to={`/campaigns/${campaignId}`}>View campaign</Link>
          </Button>
        </div>
      </div>

      {/* ─── 01 · Overview ─── */}
      <section>
        <SectionHead n="01" eyebrow="Overview" title="At a glance" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 stagger-enter">
          <ExecutiveKPICard icon={Eye} label="Total Views" value={formatNumber(totalViews)} variant="primary" />
          <ExecutiveKPICard icon={DollarSign} label="Budget Spent" value={`$${spentBudget.toFixed(2)}`} subValue={`of $${totalBudget.toFixed(0)} total`} variant="warning" />
          <ExecutiveKPICard icon={Target} label="Cost per 1K Views" value={totalViews > 0 ? `$${cpm.toFixed(2)}` : "—"} subValue="CPM" variant="default" />
          <ExecutiveKPICard icon={Film} label="Clips Published" value={totalClips.toString()} variant="success" />
          <ExecutiveKPICard icon={TrendingUp} label="Avg Views / Clip" value={formatNumber(avgViewsPerClip)} variant="primary" />
          <ExecutiveKPICard icon={DollarSign} label="Remaining Balance" value={`$${remaining.toFixed(0)}`} subValue={`${(100 - budgetPct).toFixed(1)}% remaining`} variant={budgetPct > 80 ? "danger" : "success"} />
        </div>
      </section>

      {/* ─── 02 · Campaign performance ─── */}
      <section>
        <SectionHead n="02" eyebrow="Campaign performance" title="Views growth" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {analyticsData && analyticsData.length > 0 ? (
            <ViewsChart data={analyticsData} title="Views Growth Trend" showEarnings={false} />
          ) : (
            <div className="data-panel">
              <div className="data-panel-header">
                <span className="data-panel-title">Views Growth Trend</span>
              </div>
              <div className="data-panel-body">
                <PanelEmpty
                  icon={TrendingUp}
                  title="No verified views yet"
                  copy="The trend appears here once clips are approved and views start coming in."
                  actionLabel="Review submissions"
                  actionHref={`/client/submissions/${campaignId}`}
                />
              </div>
            </div>
          )}

          <div className="data-panel">
            <div className="data-panel-header">
              <span className="data-panel-title flex items-center gap-2">
                <Trophy className="h-4 w-4 text-metal-silver" />
                Best Performing Clip
              </span>
            </div>
            <div className="data-panel-body">
              {bestClip ? (
                <div className="flex items-center gap-4 p-4 rounded-xl bg-secondary/40 border border-line-subtle">
                  <div className="p-3 rounded-xl bg-raised text-ink-secondary">
                    <Eye className="h-6 w-6" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <a href={bestClip.clip_url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium hover:text-primary truncate block flex items-center gap-1.5">
                      {bestClip.clip_url.length > 60 ? bestClip.clip_url.slice(0, 60) + "…" : bestClip.clip_url}
                      <ExternalLink className="h-3 w-3 flex-shrink-0" />
                    </a>
                    <span className="text-xs text-ink-muted capitalize mt-0.5 block">{bestClip.platform} · {new Date(bestClip.created_at).toLocaleDateString()}</span>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="text-2xl font-display font-bold">{formatNumber(bestClip.views || 0)}</div>
                    <div className="text-xs text-ink-muted">views</div>
                  </div>
                </div>
              ) : (
                <PanelEmpty
                  icon={Trophy}
                  title="No best clip yet"
                  copy="Once a clip is approved, the strongest performer shows up here."
                  actionLabel="Review submissions"
                  actionHref={`/client/submissions/${campaignId}`}
                />
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ─── 03 · Creator activity ─── */}
      <section>
        <SectionHead
          n="04"
          eyebrow="Creator activity"
          title="Top creators"
          action={
            <Button asChild variant="outline" size="sm" className="rounded-xl border-line">
              <Link to={`/client/submissions/${campaignId}`}>View all creators</Link>
            </Button>
          }
        />
        <div className="data-panel">
          <div className="data-panel-body data-panel-body--flush">
            {subsLoading ? (
              <div className="p-5 space-y-3">
                {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
              </div>
            ) : topCreators.length === 0 ? (
              <div className="p-5">
                <PanelEmpty
                  icon={Users}
                  title="No creator activity yet"
                  copy="Creators who submit clips to this campaign will appear here, ranked by verified views."
                  actionLabel="View campaign"
                  actionHref={`/campaigns/${campaignId}`}
                />
              </div>
            ) : (
              <div className="divide-y divide-line-subtle">
                {topCreators.map((creator) => (
                  <Link
                    key={creator.creatorId}
                    to={`/client/submissions/${campaignId}/user/${creator.creatorId}`}
                    className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="w-10 h-10 rounded-full bg-gradient-primary glow-primary-sm flex items-center justify-center text-base font-bold text-primary-foreground flex-shrink-0">
                      {creator.name.charAt(0) || "?"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-display font-bold truncate">{creator.name}</p>
                      <p className="text-sm text-ink-muted truncate">
                        {creator.clips} clip{creator.clips !== 1 ? "s" : ""} · {creator.approvedClips} approved
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-semibold flex items-center justify-end gap-1">
                        <Eye className="h-3.5 w-3.5 text-ink-muted" />
                        {formatNumber(creator.views)}
                      </p>
                      <p className="text-sm text-ink-secondary">${creator.earnings.toFixed(2)} earned</p>
                    </div>
                    <ChevronRight className="h-5 w-5 text-ink-muted flex-shrink-0" />
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ─── 04 · Submitted clips ─── */}
      <section>
        <SectionHead
          n="05"
          eyebrow="Submitted clips"
          title="Live content feed"
          action={
            <Button asChild variant="outline" size="sm" className="rounded-xl border-line">
              <Link to={`/client/submissions/${campaignId}`}>Review all</Link>
            </Button>
          }
        />
        <div className="data-panel">
          <div className="data-panel-body">
            {subsLoading ? (
              <div className="space-y-3">
                {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
              </div>
            ) : !submissions?.length ? (
              <PanelEmpty
                icon={Film}
                title="No content yet"
                copy="No clips have been published to this campaign yet. New submissions appear here as creators post them."
                actionLabel="View campaign"
                actionHref={`/campaigns/${campaignId}`}
              />
            ) : (
              <div className="space-y-3">
                {submissions.map((sub) => (
                  <div key={sub.id} className="flex items-center gap-4 p-4 rounded-xl bg-secondary/40 border border-line-subtle hover:border-line-highlight transition-colors">
                    <div className={`p-2 rounded-lg ${
                      sub.status === "approved" || sub.status === "paid"
                        ? "bg-emerald-500/10 text-emerald-400"
                        : sub.status === "rejected"
                        ? "bg-red-500/10 text-red-400"
                        : "bg-primary/10 text-primary"
                    }`}>
                      <Film className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <a href={sub.clip_url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium hover:text-primary truncate block">
                        {sub.clip_url}
                      </a>
                      <div className="flex items-center gap-3 mt-1 text-xs text-ink-muted">
                        <span className="capitalize">{sub.platform}</span>
                        <span>{sub.creator_profile?.full_name || "Anonymous"}</span>
                        <span>{new Date(sub.created_at).toLocaleDateString()}</span>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="flex items-center justify-end gap-1 text-sm font-semibold">
                        <Eye className="h-3.5 w-3.5 text-ink-muted" />
                        {formatNumber(sub.views || 0)}
                      </div>
                      <span className={`status ${submissionStatusClass(sub.status)} mt-1`}>
                        <span className="status-dot" />
                        <span className="capitalize">{sub.status}</span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ─── 05 · Verified views ─── */}
      <section>
        <SectionHead n="06" eyebrow="Verified views" title="Platform breakdown" />
        <div className="data-panel">
          <div className="data-panel-body">
            {platformData.length === 0 ? (
              <PanelEmpty
                icon={BarChart3}
                title="No verified views yet"
                copy="Approved clips are split by platform here, so you can see where your distribution is landing."
                actionLabel="Review submissions"
                actionHref={`/client/submissions/${campaignId}`}
              />
            ) : (
              <div className="flex flex-col sm:flex-row items-center gap-6">
                <div className="w-[140px] h-[140px] flex-shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={platformData} dataKey="value" cx="50%" cy="50%" innerRadius={35} outerRadius={65} strokeWidth={0}>
                        {platformData.map((entry, i) => (
                          <Cell key={i} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'hsl(var(--card))',
                          border: '1px solid hsl(var(--border))',
                          borderRadius: '8px',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                        }}
                        formatter={(value: number) => [formatNumber(value), 'Views']}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex-1 w-full space-y-3">
                  {platformData.map((p) => (
                    <div key={p.name} className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                        <span className="text-sm font-medium">{p.name}</span>
                        <span className="text-xs text-ink-muted">
                          {totalViews > 0 ? `${((p.value / totalViews) * 100).toFixed(1)}%` : "—"}
                        </span>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <span className="text-sm font-semibold">{formatNumber(p.value)}</span>
                        <span className="text-xs text-ink-muted ml-2">{p.clips} clip{p.clips !== 1 ? "s" : ""}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ─── 06 · Budget tracking ─── */}
      <section>
        <SectionHead n="07" eyebrow="Budget tracking" title="Budget utilization" />
        <div className="data-panel">
          <div className="data-panel-body">
            <div className="space-y-3">
              <div className="flex flex-wrap justify-between gap-2 text-sm">
                <span className="text-ink-secondary">Spent: ${spentBudget.toFixed(2)}</span>
                <span className="text-ink-secondary">Budget: ${totalBudget.toFixed(0)}</span>
              </div>
              <Progress value={Math.min(budgetPct, 100)} className="h-3" />
              <div className="flex flex-wrap justify-between gap-2">
                <p className="text-xs text-ink-muted">{budgetPct.toFixed(1)}% of budget utilized</p>
                <p className="text-xs text-ink-muted">${remaining.toFixed(2)} remaining</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 07 · Spending ─── */}
      <section>
        <SectionHead n="08" eyebrow="Spending" title="Spend by platform" />
        {platformData.length === 0 ? (
          <div className="data-panel">
            <div className="data-panel-body">
              <PanelEmpty
                icon={Wallet}
                title="No spend yet"
                copy="Spend is counted from approved clips only. Once clips are approved, the cost per platform shows up here."
                actionLabel="Review submissions"
                actionHref={`/client/submissions/${campaignId}`}
              />
            </div>
          </div>
        ) : (
          <div className="table-shell">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Platform</th>
                  <th className="tbl-num">Clips</th>
                  <th className="tbl-num">Views</th>
                  <th className="tbl-num">Spend</th>
                  <th className="tbl-num">CPM</th>
                </tr>
              </thead>
              <tbody>
                {platformData.map((p) => (
                  <tr key={p.name}>
                    <td>
                      <span className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                        {p.name}
                      </span>
                    </td>
                    <td className="tbl-num">{p.clips}</td>
                    <td className="tbl-num">{formatNumber(p.value)}</td>
                    <td className="tbl-num">${p.spend.toFixed(2)}</td>
                    <td className="tbl-num">{p.value > 0 ? `$${p.cpm.toFixed(2)}` : "—"}</td>
                  </tr>
                ))}
                <tr>
                  <td className="font-semibold text-ink">Total</td>
                  <td className="tbl-num font-semibold text-ink">{totalClips}</td>
                  <td className="tbl-num font-semibold text-ink">{formatNumber(totalViews)}</td>
                  <td className="tbl-num font-semibold text-ink">${spentBudget.toFixed(2)}</td>
                  <td className="tbl-num font-semibold text-ink">{totalViews > 0 ? `$${cpm.toFixed(2)}` : "—"}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
