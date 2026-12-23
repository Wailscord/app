export type ApexAssignment = readonly [
  hashedName: number,
  variantId: number | null,
  flags?: number | null,
  revision?: number | null,
  trackedVariantId?: number | null,
  config?: unknown,
];

export interface ApexUnitAssignments {
  evaluation_id?: string | null;
  assignments: readonly ApexAssignment[];
}

export interface ApexExperiments {
  assignments: Partial<Record<1 | 2 | 3, Record<string, ApexUnitAssignments>>>;
}
