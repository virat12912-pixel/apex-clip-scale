/**
 * CampaignDrawer — the campaign detail as a drawer, the Clipster
 * pattern. A clipper sees the brief, the audio, the requirements as
 * a checklist, example clips, the caps and minimums, and a sticky
 * Submit button, without leaving the browse page.
 *
 * The drawer only shows what the campaign actually has. Real
 * campaigns have no audio file or example clips in the database, so
 * those sections say so instead of inventing content. Demo campaigns
 * carry both, so the preview shows the full experience.
 */
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check, Copy, Download, ExternalLink, Eye, DollarSign, Music, Play, Pause,
  Clock, Trophy, X, FileText, ListChecks, Clapperboard, ArrowRight,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { formatViews, ratePer100k, ratePer1M, daysLeft } from "@/lib/payMath";
import { deriveBounties, isCapReached } from "@/lib/bounties";
import type { Campaign } from "@/hooks/useCampaigns";
import type { DemoExampleClip } from "@/lib/demo";
import { CampaignArtwork } from "./CampaignArtwork";
import { CampaignStatusBadge } from "./RateCard";

export type DrawerCampaign = Campaign & {
  audioUrl?: string | null;
  exampleClips?: DemoExampleClip[];
};

interface CampaignDrawerProps {
  campaign: DrawerCampaign | null;
  onClose: () => void;
}

function requirementItems(campaign: DrawerCampaign): string[] {
  const items: string[] = [];
  if (campaign.requirements) {
    campaign.requirements
      .split(/\n|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 2)
      .forEach((s) => items.push(s.replace(/[.!?]+$/, "")));
  }
  items.push(`At least ${formatViews(Number(campaign.min_views))} views to count`);
  if (campaign.min_payout_views) {
    items.push(`${formatViews(Number(campaign.min_payout_views))} views before payout`);
  }
  if (campaign.required_hashtags?.length) {
    items.push(`Use ${campaign.required_hashtags.join(" ")} in the caption`);
  }
  return items.slice(0, 8);
}

export function CampaignDrawer({ campaign, onClose }: CampaignDrawerProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [audioTime, setAudioTime] = useState({ current: 0, duration: 0 });
  const progressRef = useRef<HTMLDivElement>(null);

  const formatTime = (secs: number) => {
    if (!Number.isFinite(secs) || secs <= 0) return "0:00";
    const m = Math.floor(secs / 60);
    const sec = Math.floor(secs % 60);
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  const seekAudio = (e: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    const bar = progressRef.current;
    if (!audio || !bar || !audioTime.duration) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audioTime.duration;
  };

  const open = campaign !== null;
  const capReached = campaign ? isCapReached(campaign) : false;
  const bounties = campaign ? deriveBounties(campaign) : [];
  const pool = bounties[0];
  const left = campaign ? daysLeft(campaign.end_date) : null;
  const tiktokLink = campaign?.required_links?.find((l) => l.includes("tiktok"));

  const toggleAudio = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
    } else {
      void audio.play();
    }
  };

  const copyAudioLink = async () => {
    if (!campaign?.audioUrl) return;
    try {
      await navigator.clipboard.writeText(campaign.audioUrl);
      setCopied(true);
      toast({ title: "Audio link copied" });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Could not copy the link", variant: "destructive" });
    }
  };

  return (
    <Sheet open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <SheetContent side="right" className="flex w-full flex-col overflow-y-auto p-0 sm:max-w-lg">
        {campaign && (
          <>
            {/* Artwork on the campaign light field — the visual focus.
                Only rendered when the campaign actually has artwork. */}
            {campaign.image_url && (
              <div className="border-b border-line-subtle">
                <CampaignArtwork campaign={campaign} aspect="aspect-[16/9]" />
              </div>
            )}
            <div className="relative bg-gunmetal texture-brushed border-b border-steel px-6 pb-6 pt-8">
              <SheetHeader className="text-left">
                <div className="mb-3 flex items-center gap-2">
                  {campaign.niche && (
                    <span className="rounded-md bg-background/60 px-2 py-0.5 text-xs capitalize text-muted-foreground backdrop-blur-sm">
                      {campaign.niche}
                    </span>
                  )}
                  <CampaignStatusBadge status={campaign.status} capReached={capReached} />
                </div>
                <SheetTitle className="font-display text-2xl font-bold leading-tight">{campaign.name}</SheetTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  by {campaign.creator_profile?.full_name || "Amplify brand"}
                </p>
              </SheetHeader>
            </div>

            <div className="flex-1 space-y-6 px-6 py-6">
              {/* Audio preview */}
              <section>
                <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  <Music className="h-4 w-4 text-primary" /> Audio
                </h3>
                {campaign.audioUrl ? (
                  <div className="rounded-xl border border-line-subtle bg-raised/60 p-4">
                    <audio
                      ref={audioRef}
                      src={campaign.audioUrl}
                      onPlay={() => setPlaying(true)}
                      onPause={() => setPlaying(false)}
                      onEnded={() => setPlaying(false)}
                      onTimeUpdate={(e) => setAudioTime({ current: e.currentTarget.currentTime, duration: e.currentTarget.duration || 0 })}
                      onLoadedMetadata={(e) => setAudioTime((t) => ({ ...t, duration: e.currentTarget.duration || 0 }))}
                      className="hidden"
                    />
                    <div className="flex items-center gap-3">
                      <button
                        onClick={toggleAudio}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
                        aria-label={playing ? "Pause audio" : "Play audio"}
                      >
                        {playing ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">Official sound</p>
                        <p className="text-xs text-muted-foreground">Tap play to hear the track before you clip it.</p>
                      </div>
                    </div>
                    <div
                      ref={progressRef}
                      onClick={seekAudio}
                      role="slider"
                      aria-label="Seek audio"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(audioTime.duration)}
                      aria-valuenow={Math.round(audioTime.current)}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        const audio = audioRef.current;
                        if (!audio) return;
                        if (e.key === "ArrowRight") audio.currentTime = Math.min(audioTime.duration, audio.currentTime + 5);
                        if (e.key === "ArrowLeft") audio.currentTime = Math.max(0, audio.currentTime - 5);
                      }}
                      className="mt-3 h-1.5 cursor-pointer overflow-hidden rounded-full bg-raised"
                    >
                      <div
                        className="h-full rounded-full bg-platinum transition-[width] duration-150"
                        style={{ width: `${audioTime.duration ? (audioTime.current / audioTime.duration) * 100 : 0}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-muted-foreground">
                      <span>{formatTime(audioTime.current)}</span>
                      <span>{formatTime(audioTime.duration)}</span>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button variant="outline" size="sm" onClick={copyAudioLink} className="flex-1 rounded-lg">
                        <Copy className="mr-1.5 h-3.5 w-3.5" />
                        {copied ? "Copied" : "Copy link"}
                      </Button>
                      <Button variant="outline" size="sm" asChild className="flex-1 rounded-lg">
                        <a href={campaign.audioUrl} download>
                          <Download className="mr-1.5 h-3.5 w-3.5" />
                          Download
                        </a>
                      </Button>
                      {tiktokLink && (
                        <Button variant="outline" size="sm" asChild className="flex-1 rounded-lg">
                          <a href={tiktokLink} target="_blank" rel="noreferrer">
                            <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                            Open in TikTok
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-line-subtle bg-raised/40 p-4">
                    <p className="text-sm text-muted-foreground">
                      No audio attached to this campaign yet. The brief below is what to clip.
                    </p>
                    {tiktokLink && (
                      <Button variant="outline" size="sm" asChild className="mt-3 rounded-lg">
                        <a href={tiktokLink} target="_blank" rel="noreferrer">
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                          Open in TikTok
                        </a>
                      </Button>
                    )}
                  </div>
                )}
              </section>

              {/* Brief */}
              <section>
                <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  <FileText className="h-4 w-4 text-primary" /> Brief
                </h3>
                <p className="text-sm leading-relaxed text-foreground/90">
                  {campaign.description || "No brief provided for this campaign."}
                </p>
              </section>

              {/* Requirements checklist */}
              <section>
                <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  <ListChecks className="h-4 w-4 text-primary" /> Requirements
                </h3>
                <ul className="space-y-2.5">
                  {requirementItems(campaign).map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15">
                        <Check className="h-3 w-3 text-primary" />
                      </span>
                      <span className="text-foreground/90">{item}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Example clips */}
              <section>
                <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  <Clapperboard className="h-4 w-4 text-primary" /> Example clips
                </h3>
                {campaign.exampleClips?.length ? (
                  <div className="space-y-2">
                    {campaign.exampleClips.map((clip) => (
                      <div key={clip.title} className="flex items-center gap-3 rounded-xl border border-line-subtle bg-raised/40 p-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-platinum/10" title="Example clip — no link attached">
                          <Clapperboard className="h-4 w-4 text-platinum" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{clip.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatViews(clip.views)} views · {clip.durationSec}s · example, no link
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-line-subtle bg-raised/40 p-4 text-sm text-muted-foreground">
                    No example clips yet. Be the first to set the standard for this campaign.
                  </p>
                )}
              </section>

              {/* Caps and minimums */}
              <section>
                <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  <DollarSign className="h-4 w-4 text-primary" /> Pay and limits
                </h3>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-xl border border-line-subtle bg-raised/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Pays per 100K</p>
                    <p className="font-display text-lg font-bold text-primary">
                      ${ratePer100k(campaign.rate_value, campaign.rate_unit).toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-line-subtle bg-raised/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Pays per 1M</p>
                    <p className="font-display text-lg font-bold text-primary">
                      ${ratePer1M(campaign.rate_value, campaign.rate_unit).toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-line-subtle bg-raised/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Min views</p>
                    <p className="font-display text-lg font-bold">{formatViews(Number(campaign.min_views))}</p>
                  </div>
                  <div className="rounded-xl border border-line-subtle bg-raised/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Max per post</p>
                    <p className="font-display text-lg font-bold">
                      {campaign.max_earnings_per_post ? `$${campaign.max_earnings_per_post}` : "No cap"}
                    </p>
                  </div>
                  {/* Earning caps (2026-12-04): both caps are shown
                      wherever pay is shown — the per-video max above
                      and the per-creator cap here. */}
                  <div className="rounded-xl border border-line-subtle bg-raised/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Earning cap / creator</p>
                    <p className="font-display text-lg font-bold">
                      {campaign.earning_cap ? `$${campaign.earning_cap}` : "No cap"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-line-subtle bg-raised/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Pool left</p>
                    <p className="font-display text-lg font-bold">
                      ${Math.max(0, Number(campaign.total_budget) - Number(campaign.spent_budget)).toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl border border-line-subtle bg-raised/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Runs until</p>
                    <p className="font-display text-lg font-bold">
                      {left === null ? "Open" : left === 0 ? "Today" : `${left} days`}
                    </p>
                  </div>
                </div>
                {pool && (
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Trophy className="h-3.5 w-3.5 text-primary" />
                    {pool.status === "live"
                      ? `${pool.slotsOpen} paid ${pool.slotsOpen === 1 ? "slot" : "slots"} still open in this pool.`
                      : "This pool is full. New clips are not counted."}
                  </p>
                )}
                <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Eye className="h-3.5 w-3.5 text-primary" />
                  Views count only after you submit, and only verified views pay.
                </p>
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  Payouts go out after the cycle closes and the final review clears.
                </p>
              </section>
            </div>

            {/* Sticky submit */}
            <div className="sticky bottom-0 border-t border-line-subtle bg-background/95 px-6 py-4 backdrop-blur-sm">
              <Button
                className="h-12 w-full rounded-xl bg-gradient-primary font-display text-base font-bold"
                disabled={capReached}
                onClick={() => navigate(`/campaigns/${campaign.id}`)}
              >
                {capReached ? (
                  <>
                    <X className="mr-2 h-4 w-4" /> Cap reached — no new clips
                  </>
                ) : (
                  <>
                    Submit Content <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>
              <p className="mt-2 text-center text-[11px] text-muted-foreground">
                Posting first, then submitting the link, is how views start counting.
              </p>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
