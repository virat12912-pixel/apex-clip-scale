import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { Smartphone, Camera, Play } from "lucide-react";

interface CampaignFiltersModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApply: (filters: FilterValues) => void;
  currentFilters: FilterValues;
}

export interface FilterValues {
  platforms: string[];
  minRate: number;
  maxRate: number;
  minViews: number;
}

const platformOptions = [
  { id: "tiktok", label: "TikTok", icon: Smartphone },
  { id: "instagram", label: "Instagram", icon: Camera },
  { id: "youtube", label: "YouTube", icon: Play },
];

export function CampaignFiltersModal({
  open,
  onOpenChange,
  onApply,
  currentFilters,
}: CampaignFiltersModalProps) {
  const [filters, setFilters] = useState<FilterValues>(currentFilters);

  // H-27: sync local state from the current filters every time the modal
  // opens — otherwise a "Clear Filters" elsewhere leaves stale values
  // here, and applying re-applies filters the user already cleared.
  useEffect(() => {
    if (open) setFilters(currentFilters);
  }, [open, currentFilters]);

  const handlePlatformToggle = (platform: string) => {
    setFilters((prev) => ({
      ...prev,
      platforms: prev.platforms.includes(platform)
        ? prev.platforms.filter((p) => p !== platform)
        : [...prev.platforms, platform],
    }));
  };

  const handleApply = () => {
    onApply(filters);
    onOpenChange(false);
  };

  const handleReset = () => {
    const defaultFilters: FilterValues = {
      platforms: [],
      minRate: 0,
      maxRate: 500,
      minViews: 0,
    };
    setFilters(defaultFilters);
    onApply(defaultFilters);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-line bg-elevated sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Filter Campaigns</DialogTitle>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Platforms */}
          <div className="space-y-3">
            <Label>Platforms</Label>
            <div className="flex flex-wrap gap-2">
              {platformOptions.map((platform) => (
                <button
                  key={platform.id}
                  onClick={() => handlePlatformToggle(platform.id)}
                  aria-pressed={filters.platforms.includes(platform.id)}
                  className={`flex h-12 items-center gap-2 px-4 rounded-xl text-sm font-medium transition-colors ${
                    filters.platforms.includes(platform.id)
                      ? "bg-primary text-primary-foreground"
                      : "bg-raised border border-line-subtle text-ink-secondary hover:text-ink hover:border-line-highlight"
                  }`}
                >
                  <platform.icon className="h-4 w-4" />
                  {platform.label}
                </button>
              ))}
            </div>
          </div>

          {/* Rate Range */}
          <div className="space-y-3">
            <div className="flex justify-between">
              <Label>RPM ($ per 1,000 views)</Label>
              <span className="text-sm text-muted-foreground">
                ${filters.minRate} - ${filters.maxRate}
              </span>
            </div>
            <Slider
              value={[filters.minRate, filters.maxRate]}
              min={0}
              max={500}
              step={10}
              onValueChange={([min, max]) =>
                setFilters({ ...filters, minRate: min, maxRate: max })
              }
              className="w-full"
            />
          </div>

          {/* Min Views */}
          <div className="space-y-3">
            <div className="flex justify-between">
              <Label>Minimum Views Required</Label>
              <span className="text-sm text-muted-foreground">
                {filters.minViews >= 1000
                  ? (filters.minViews / 1000).toFixed(0) + "K"
                  : filters.minViews}
              </span>
            </div>
            <Slider
              value={[filters.minViews]}
              min={0}
              max={100000}
              step={1000}
              onValueChange={([value]) => setFilters({ ...filters, minViews: value })}
              className="w-full"
            />
          </div>
        </div>

        <div className="flex gap-3">
          <Button variant="outline" onClick={handleReset} className="h-12 flex-1 border-line">
            Reset
          </Button>
          <Button onClick={handleApply} className="h-12 flex-1 bg-gradient-primary">
            Apply Filters
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
