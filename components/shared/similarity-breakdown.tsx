import type { SimilarityScores } from "@/types/domain";

interface SimilarityBreakdownProps {
  scores: SimilarityScores;
  isPreview?: boolean;
}

const dimensions: { key: keyof Omit<SimilarityScores, "overall">; label: string }[] = [
  { key: "visual", label: "Visual Features" },
  { key: "semantic", label: "Description Match" },
  { key: "spatial", label: "Location Proximity" },
  { key: "temporal", label: "Time Window" },
];

export function SimilarityBreakdown({
  scores,
  isPreview = true,
}: SimilarityBreakdownProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
        <span className="text-xs font-medium text-[#526077]">
          Composite Match Index {isPreview ? "(Preview)" : ""}
        </span>
        <span className="font-mono text-sm font-semibold tabular-nums text-[#2563EB]">
          {scores.overall}%
        </span>
      </div>

      <div className="space-y-2.5">
        {dimensions.map(({ key, label }) => {
          const value = scores[key];
          return (
            <div key={key} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#0B1220]">{label}</span>
                <span className="font-mono tabular-nums text-[#526077]">
                  {value}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2F7]">
                <div
                  className="h-full rounded-full bg-[#2563EB] transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
