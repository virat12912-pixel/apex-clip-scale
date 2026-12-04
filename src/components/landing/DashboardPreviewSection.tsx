import { BarChart3, CircleDollarSign, FileCheck2, LayoutDashboard, Megaphone, Send } from "lucide-react";
import { Link } from "react-router-dom";
import logo from "@/assets/logo.png";

const workspaceSteps = [
  { icon: Send, title: "Submit the public post link", copy: "The clip is connected to the selected campaign and creator account." },
  { icon: FileCheck2, title: "Complete campaign checks", copy: "Account ownership, caption or bio-link requirements and view data are checked as applicable." },
  { icon: BarChart3, title: "Follow review and performance", copy: "Pending estimates stay separate until a submission is accepted and eligible performance counts." },
  { icon: CircleDollarSign, title: "Move through final review and payout", copy: "Approved final analytics unlock the campaign payout request; processing and paid states remain distinct." },
];

const DashboardPreviewSection = () => {
  return (
    <section id="product" className="landing-anchor border-b border-border bg-background">
      <div className="landing-container landing-section">
        <div className="grid gap-5 lg:grid-cols-[1fr_0.7fr] lg:items-end">
          <div>
            <p className="landing-eyebrow mb-4">Product preview</p>
            <h2 className="landing-title text-4xl sm:text-5xl">The work and its status, in one place.</h2>
          </div>
          <p className="landing-body max-w-xl text-[15px] lg:justify-self-end">
            Amplify keeps campaign requirements, submission review, performance and earnings connected — without treating pending numbers as approved results.
          </p>
        </div>

        <div className="landing-shadow mt-10 overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between gap-4 border-b border-border px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2.5">
              <img src={logo} alt="" className="h-6 w-6" />
              <span className="text-sm font-semibold text-foreground">Creator workspace</span>
            </div>
            <span className="text-right text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Illustrative · no account data</span>
          </div>

          <div className="grid md:grid-cols-[13rem_1fr]">
            <aside aria-label="Illustrative workspace navigation" className="border-b border-border bg-secondary/30 p-3 md:border-b-0 md:border-r md:p-4">
              <div className="grid grid-cols-2 gap-1 md:grid-cols-1">
                <span className="flex items-center gap-2 rounded-md px-3 py-2.5 text-xs text-muted-foreground"><LayoutDashboard className="h-4 w-4" />Overview</span>
                <span className="flex items-center gap-2 rounded-md bg-primary/10 px-3 py-2.5 text-xs font-semibold text-primary"><Megaphone className="h-4 w-4" />Campaigns</span>
                <span className="flex items-center gap-2 rounded-md px-3 py-2.5 text-xs text-muted-foreground"><Send className="h-4 w-4" />Submissions</span>
                <span className="flex items-center gap-2 rounded-md px-3 py-2.5 text-xs text-muted-foreground"><CircleDollarSign className="h-4 w-4" />Earnings</span>
              </div>
            </aside>

            <div className="min-w-0 p-4 sm:p-6 lg:p-8">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Campaign workspace</p>
                  <h3 className="mt-1 font-sans text-lg font-semibold text-foreground">From brief to final review</h3>
                </div>
                <span className="rounded-sm border border-border px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Product illustration</span>
              </div>

              <dl className="grid gap-px border-b border-border bg-border sm:grid-cols-3">
                <div className="bg-card py-4 sm:pr-4">
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Platform</dt>
                  <dd className="mt-1 text-sm font-medium text-foreground">Set by the brief</dd>
                </div>
                <div className="bg-card py-4 sm:px-4">
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Eligible views</dt>
                  <dd className="mt-1 text-sm font-medium text-foreground">Rate, thresholds and caps</dd>
                </div>
                <div className="bg-card py-4 sm:pl-4">
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Budget</dt>
                  <dd className="mt-1 text-sm font-medium text-foreground">Approved-spend tracked</dd>
                </div>
              </dl>

              <ol className="mt-2 divide-y divide-border">
                {workspaceSteps.map((step, index) => (
                  <li key={step.title} className="grid grid-cols-[auto_1fr] gap-3 py-4 sm:grid-cols-[auto_1fr_auto] sm:items-center sm:gap-4">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-secondary text-primary">
                      <step.icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h4 className="font-sans text-sm font-semibold text-foreground">{step.title}</h4>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{step.copy}</p>
                    </div>
                    <span className="col-start-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground sm:col-start-auto">Step 0{index + 1}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-xs leading-relaxed text-muted-foreground">This illustration explains the workflow; it does not show a live campaign or performance figures.</p>
          <Link to="/auth" className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary hover:text-foreground">Sign in to your workspace →</Link>
        </div>
      </div>
    </section>
  );
};

export default DashboardPreviewSection;
