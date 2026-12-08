export type ReportKind = "lost" | "found";

export type CaseStatus =
  | "lost"
  | "found"
  | "investigating"
  | "matched"
  | "verifying"
  | "flagged"
  | "recovered"
  | "closed";

export interface SimilarityScores {
  overall: number;
  visual: number;
  semantic: number;
  spatial: number;
  temporal: number;
}

export interface ItemReport {
  id: string;
  caseCode: string;
  kind: ReportKind;
  title: string;
  category: string;
  description: string;
  locationName: string;
  reportedAt: string;
  status: CaseStatus;
  imageUrl?: string;
  tags: string[];
}

export interface InvestigationStep {
  id: string;
  agentName: string;
  action: string;
  detail: string;
  timestamp: string;
  status: "completed" | "active" | "pending" | "flagged";
}

export interface MatchCandidate {
  id: string;
  caseCode: string;
  lostItemTitle: string;
  foundItemTitle: string;
  locationDelta: string;
  timeDelta: string;
  status: CaseStatus;
  scores: SimilarityScores;
  isPreview?: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  type: "match" | "verification" | "security" | "recovery";
}

export interface ClaimRecord {
  id: string;
  caseCode: string;
  itemTitle: string;
  claimantLabel: string;
  submittedAt: string;
  status: "verifying" | "approved" | "flagged";
  riskNote: string;
}

export interface RecoveryRecord {
  id: string;
  caseCode: string;
  itemTitle: string;
  handoffLocation: string;
  scheduledFor: string;
  status: "scheduled" | "recovered";
}
