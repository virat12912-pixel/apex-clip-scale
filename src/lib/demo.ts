/**
 * Demo data for the new UI preview.
 *
 * Everything in this file is clearly labelled demo data. It is used in
 * exactly two places:
 *  1. The landing page (campaign preview, demo dashboard) — always
 *     labelled "Demo data" on screen.
 *  2. The campaigns page, ONLY when VITE_DEMO_MODE=true at build time
 *     (the public preview build). Production builds never set it, so
 *     real users only ever see live campaigns from Supabase.
 *
 * No demo figure is a real Amplify number. Amplify's real numbers
 * (2.4M+ views delivered, 500+ creators, 98% payout rate) live in the
 * hero and are not mixed with demo data.
 */
import type { Campaign, PlatformType } from "@/hooks/useCampaigns";

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

export interface DemoExampleClip {
  title: string;
  views: number;
  durationSec: number;
}

export interface DemoCampaign extends Campaign {
  audioUrl?: string | null;
  exampleClips?: DemoExampleClip[];
}

const SAMPLE_AUDIO = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3";

function daysFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

export const DEMO_CAMPAIGNS: DemoCampaign[] = [
  {
    id: "demo-neon-rush",
    created_by: "demo-brand",
    name: "Neon Rush — official sound",
    description:
      "Neon Rush is a late night drive song. Cut the chorus over night city clips, fast cuts, and let the drop land on the brightest frame.",
    requirements:
      "English captions only. No reposts or duplicates. Use the official sound. Keep the brand name on screen for the first 3 seconds.",
    platforms: ["tiktok", "instagram"] as PlatformType[],
    niche: "music",
    rate_value: 0.45,
    rate_unit: 1000,
    min_views: 2000,
    min_payout_views: 10000,
    max_earnings_per_post: 4,
    earning_cap: null,
    total_budget: 5000,
    spent_budget: 3270,
    status: "active",
    image_url: null,
    duration_days: 30,
    end_date: daysFromNow(12),
    required_hashtags: ["#neonrush", "#amplifypartner"],
    required_links: ["https://www.tiktok.com/@demo-neonrush"],
    created_at: daysAgo(18),
    updated_at: daysAgo(1),
    creator_profile: { full_name: "Neon Rush", avatar_url: null },
    audioUrl: SAMPLE_AUDIO,
    exampleClips: [
      { title: "Night drive cut, drop on the bridge lights", views: 412_000, durationSec: 28 },
      { title: "Chorus over city timelapse", views: 188_500, durationSec: 31 },
      { title: "First listen reaction", views: 96_200, durationSec: 24 },
    ],
  },
  {
    id: "demo-pixel-quest",
    created_by: "demo-brand",
    name: "Pixel Quest launch",
    description:
      "Pixel Quest is a roguelite about a knight who keeps the same sword across every run. Show one run, one boss, and the moment the build comes together.",
    requirements:
      "Show real gameplay, no trailer footage. No AI voiceover. English only. Tag the game in the caption.",
    platforms: ["tiktok", "youtube"] as PlatformType[],
    niche: "gaming",
    rate_value: 0.6,
    rate_unit: 1000,
    min_views: 5000,
    min_payout_views: 10000,
    max_earnings_per_post: 6,
    earning_cap: null,
    total_budget: 8000,
    spent_budget: 7910,
    status: "active",
    image_url: null,
    duration_days: 21,
    end_date: daysFromNow(4),
    required_hashtags: ["#pixelquest"],
    required_links: null,
    created_at: daysAgo(17),
    updated_at: daysAgo(1),
    creator_profile: { full_name: "Pixel Quest", avatar_url: null },
    exampleClips: [
      { title: "Boss fight, no damage run", views: 1_240_000, durationSec: 42 },
      { title: "The build that broke the game", views: 533_000, durationSec: 35 },
    ],
  },
  {
    id: "demo-iron-forge",
    created_by: "demo-brand",
    name: "Iron Forge challenge",
    description:
      "30 days, one barbell, no excuses. Film your day 1 lift next to your day 30 lift and let the difference speak.",
    requirements:
      "Film your own lifts. No gym footage that is not yours. Keep it under 45 seconds.",
    platforms: ["tiktok", "instagram", "youtube"] as PlatformType[],
    niche: "fitness",
    rate_value: 0.35,
    rate_unit: 1000,
    min_views: 1000,
    min_payout_views: 10000,
    max_earnings_per_post: 3,
    earning_cap: null,
    total_budget: 3000,
    spent_budget: 1240,
    status: "active",
    image_url: null,
    duration_days: 30,
    end_date: daysFromNow(19),
    required_hashtags: ["#ironforge", "#30daychallenge"],
    required_links: null,
    created_at: daysAgo(11),
    updated_at: daysAgo(2),
    creator_profile: { full_name: "Iron Forge", avatar_url: null },
    exampleClips: [
      { title: "Day 1 vs day 30 squat", views: 268_000, durationSec: 29 },
      { title: "The lift that almost did not happen", views: 74_300, durationSec: 33 },
    ],
  },
  {
    id: "demo-lumen-phone",
    created_by: "demo-brand",
    name: "Lumen phone drop",
    description:
      "The Lumen phone films in the dark. One clip: take it somewhere dark, film something ordinary, and show what the sensor sees.",
    requirements:
      "Film on the Lumen phone. No studio lighting. Show the phone in the first 5 seconds.",
    platforms: ["tiktok", "youtube"] as PlatformType[],
    niche: "tech",
    rate_value: 0.8,
    rate_unit: 1000,
    min_views: 10000,
    min_payout_views: 10000,
    max_earnings_per_post: 10,
    earning_cap: null,
    total_budget: 12000,
    spent_budget: 5600,
    status: "active",
    image_url: null,
    duration_days: 30,
    end_date: daysFromNow(21),
    required_hashtags: ["#lumenphone"],
    required_links: null,
    created_at: daysAgo(9),
    updated_at: daysAgo(1),
    creator_profile: { full_name: "Lumen", avatar_url: null },
    exampleClips: [
      { title: "Filming a street market at 2am", views: 892_000, durationSec: 38 },
      { title: "Night mode vs the real thing", views: 341_000, durationSec: 26 },
    ],
  },
  {
    id: "demo-golden-hour",
    created_by: "demo-brand",
    name: "Golden Hour Eats",
    description:
      "A food truck that only opens at sunset. Film the line, the grill, and the first bite.",
    requirements:
      "Film at the truck. No stock food footage. Keep the menu board in frame once.",
    platforms: ["instagram", "tiktok"] as PlatformType[],
    niche: "food",
    rate_value: 0.3,
    rate_unit: 1000,
    min_views: 1000,
    min_payout_views: 10000,
    max_earnings_per_post: 2.5,
    earning_cap: null,
    total_budget: 2000,
    spent_budget: 2000,
    status: "completed",
    image_url: null,
    duration_days: 14,
    end_date: daysAgo(1),
    required_hashtags: ["#goldenhour"],
    required_links: null,
    created_at: daysAgo(15),
    updated_at: daysAgo(1),
    creator_profile: { full_name: "Golden Hour Eats", avatar_url: null },
    exampleClips: [{ title: "The sunset burger line", views: 156_000, durationSec: 27 }],
  },
  {
    id: "demo-midnight-drive",
    created_by: "demo-brand",
    name: "Midnight Drive podcast",
    description:
      "A podcast about the jobs nobody sees at night. Clip the story that made the host go quiet.",
    requirements:
      "Clip a real moment from an episode. Link the episode in the caption. No AI voices.",
    platforms: ["tiktok", "instagram", "youtube"] as PlatformType[],
    niche: "music",
    rate_value: 0.5,
    rate_unit: 1000,
    min_views: 2000,
    min_payout_views: 10000,
    max_earnings_per_post: 5,
    earning_cap: null,
    total_budget: 6000,
    spent_budget: 980,
    status: "active",
    image_url: null,
    duration_days: 45,
    end_date: daysFromNow(38),
    required_hashtags: ["#midnightdrive"],
    required_links: null,
    created_at: daysAgo(7),
    updated_at: daysAgo(1),
    creator_profile: { full_name: "Midnight Drive", avatar_url: null },
    audioUrl: SAMPLE_AUDIO,
    exampleClips: [
      { title: "The night shift story", views: 445_000, durationSec: 44 },
      { title: "Why the host went quiet", views: 201_000, durationSec: 39 },
    ],
  },
];

export interface DemoClipRow {
  title: string;
  creator: string;
  platform: string;
  views: number;
  earnings: number;
  status: "Verified" | "Checking" | "Decided";
}

export interface DemoRange {
  label: string;
  views: number;
  spend: number;
  clips: number;
  series: number[];
}

export const DEMO_DASHBOARD = {
  brand: "Northwind Coffee",
  balance: 4260,
  ranges: {
    "7D": { label: "7D", views: 3_400_000, spend: 6120, clips: 148, series: [210, 340, 290, 480, 520, 610, 950] },
    "30D": { label: "30D", views: 21_600_000, spend: 32788, clips: 912, series: [1200, 1900, 1600, 2400, 3100, 2900, 3600, 4100, 3800, 5200] },
    "90D": { label: "90D", views: 58_200_000, spend: 88400, clips: 2410, series: [3200, 4100, 3900, 5200, 6100, 5800, 7400, 8100, 7600, 9400] },
  } as Record<string, DemoRange>,
  topClips: [
    { title: "The 6am pour that broke the feed", creator: "creator_84", platform: "TikTok", views: 1_840_000, earnings: 828, status: "Verified" },
    { title: "Cold brew, three ways", creator: "creator_12", platform: "Instagram", views: 1_120_000, earnings: 504, status: "Verified" },
    { title: "Barista vs the morning rush", creator: "creator_57", platform: "TikTok", views: 864_000, earnings: 389, status: "Verified" },
    { title: "Why the beans matter", creator: "creator_31", platform: "YouTube", views: 402_000, earnings: 181, status: "Checking" },
    { title: "First sip reaction", creator: "creator_19", platform: "Instagram", views: 188_000, earnings: 85, status: "Decided" },
  ] as DemoClipRow[],
};
