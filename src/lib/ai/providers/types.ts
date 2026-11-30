import type { Extraction, MatchResult } from "@/lib/ai/schema";
import type { PreparedInput } from "@/lib/ai/prepare";

export interface MatchCandidateLine {
  line: number;
  name: string;
  unit: string;
  candidates: { id: string; name: string; unit: string; package_size: string | null; attributes: string | null }[];
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  extractInvoice(inputs: PreparedInput[]): Promise<Extraction>;
  matchProducts(lines: MatchCandidateLine[]): Promise<MatchResult>;
}

export class AiError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
  }
}
