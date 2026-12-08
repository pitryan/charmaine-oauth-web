// Step 5.3: Lossless 1:1 legacy migration (charmaine_memories -> persona_memories),
// strict per-row verifier, and privacy-guarded shared_event candidate curation.
//
// Safety boundaries:
// - Never mutates or deletes rows in public.charmaine_memories.
// - Never touches production; intended for local PGlite and approved staging copies.
// - Default posture: every eligible legacy row remains private to persona 'syzeline'.
// - Shared event curation produces draft proposals only, never auto-canonized or auto-shared.

export interface QueryExecutor {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
}

export interface LegacyMemoryRow {
  id: string;
  memory_key: string;
  owner_id: string;
  title: string;
  memory_text: string;
  perspective: string;
  period: string | null;
  school_year: string | null;
  event_year: number | null;
  category: string;
  people: string[];
  tags: string[];
  emotion: string | null;
  clarity: string;
  origin: string;
  canon_status: string;
  importance: number;
  details: Record<string, unknown>;
  created_at: string | Date;
}

export interface PersonaMemoryRow {
  memory_id: string;
  legacy_source_id: string | null;
  owner_issuer: string;
  owner_subject_id: string;
  persona_id: string;
  memory_key: string;
  shared_event_id: string | null;
  title: string;
  memory_text: string;
  period: string | null;
  school_year: string | null;
  event_year: number | null;
  category: string;
  people: string[];
  tags: string[];
  emotion: string | null;
  clarity: string;
  origin: string;
  canon_status: string;
  importance: number;
  details: Record<string, unknown>;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface MigrationOptions {
  ownerIssuer: string;
  ownerSubjectIds?: string[];
  requireExplicitOwnerScope?: boolean;
}

export interface VerifyLosslessOptions extends MigrationOptions {
  expectedLegacySnapshotSha256: string;
  redactSensitiveValues?: boolean;
}

export interface MigrationSkipRecord {
  legacy_id: string;
  memory_key: string;
  reason: string;
}

export interface DryRunMigrationResult {
  owner_issuer: string;
  target_persona_id: "syzeline";
  total_legacy_rows: number;
  eligible_rows: number;
  inserted_rows: number;
  already_migrated_rows: number;
  skipped: MigrationSkipRecord[];
  legacy_snapshot_before_sha256: string;
  legacy_snapshot_after_sha256: string;
  legacy_immutable: boolean;
}

export interface RowDiff {
  legacy_id: string;
  memory_key: string;
  field: string;
  expected: unknown;
  actual: unknown;
}

export interface LosslessVerificationReport {
  passed: boolean;
  owner_issuer: string;
  target_persona_id: "syzeline";
  eligible_source_count: number;
  migrated_target_count: number;
  missing_legacy_ids: string[];
  unexpected_target_legacy_ids: string[];
  diffs: RowDiff[];
  legacy_immutable: boolean;
}

export interface SharedEventTemporalAnchor {
  temporal_precision: string;
  occurred_on: string | null;
  occurred_at: string | null;
  event_year: number | null;
  period: string | null;
  school_year: string | null;
  temporal_note: string | null;
  uncertain_fields: string[];
}

export interface SharedEventCandidate {
  dedup_key: string;
  source_legacy_ids: string[];
  source_memory_keys: string[];
  source_canon_statuses: string[];
  proposed_canon_status: "draft";
  factual_core: string;
  temporal_anchor: SharedEventTemporalAnchor;
  people_hints: string[];
  proposed_grant_personas: ["syzeline"];
  proposed_required_approvers: ["syzeline"];
  proposed_syzeline_perception: {
    owner_persona_id: "syzeline";
    share_by_default: false;
    source_memory_keys: string[];
    note: string;
  };
  mapping_reason: string;
}

export interface DeduplicatedSourceRecord {
  legacy_id: string;
  memory_key: string;
  merged_into_dedup_key: string;
  reason: string;
}

export interface SharedEventCurationReport {
  total_evaluated: number;
  candidates: SharedEventCandidate[];
  deduplicated_sources: DeduplicatedSourceRecord[];
  skipped: MigrationSkipRecord[];
}

function assertValidIssuer(ownerIssuer: string): string {
  const trimmed = ownerIssuer.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 2048 ||
    trimmed !== ownerIssuer ||
    /\s/.test(trimmed)
  ) {
    throw new Error(`Invalid ownerIssuer: ${JSON.stringify(ownerIssuer)}`);
  }
  return trimmed;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const SENSITIVE_DIFF_FIELDS = new Set([
  "title",
  "memory_text",
  "emotion",
  "details",
  "people",
  "tags",
]);

function assertOwnerScope(options: MigrationOptions): string[] | undefined {
  if (options.requireExplicitOwnerScope) {
    if (!options.ownerSubjectIds || options.ownerSubjectIds.length === 0) {
      throw new Error(
        "Explicit non-empty ownerSubjectIds is required when requireExplicitOwnerScope is enabled",
      );
    }
  }
  if (options.ownerSubjectIds) {
    for (const id of options.ownerSubjectIds) {
      if (!UUID_RE.test(id)) {
        throw new Error(`Invalid ownerSubjectId UUID: ${JSON.stringify(id)}`);
      }
    }
  }
  return options.ownerSubjectIds;
}

export function canonicalizeValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

function normalizeTimestampMs(value: string | Date): number {
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid timestamp value: ${String(value)}`);
  }
  return ms;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function snapshotLegacyTable(db: QueryExecutor): Promise<string> {
  const res = await db.query<{ row: Record<string, unknown> }>(
    "select to_jsonb(t) as row from public.charmaine_memories t order by id",
  );
  return await sha256Hex(canonicalJson(res.rows.map((r) => r.row)));
}

export async function fetchLegacyMemories(
  db: QueryExecutor,
  ownerSubjectIds?: string[],
): Promise<LegacyMemoryRow[]> {
  if (ownerSubjectIds && ownerSubjectIds.length > 0) {
    const res = await db.query<LegacyMemoryRow>(
      `select id, memory_key, owner_id, title, memory_text, perspective,
              period, school_year, event_year, category, people, tags,
              emotion, clarity, origin, canon_status, importance, details,
              created_at
         from public.charmaine_memories
        where owner_id = any($1::uuid[])
        order by created_at asc, id asc`,
      [ownerSubjectIds],
    );
    return res.rows;
  }

  const res = await db.query<LegacyMemoryRow>(
    `select id, memory_key, owner_id, title, memory_text, perspective,
            period, school_year, event_year, category, people, tags,
            emotion, clarity, origin, canon_status, importance, details,
            created_at
       from public.charmaine_memories
      order by created_at asc, id asc`,
  );
  return res.rows;
}

export async function migrateLegacySyzelineMemories(
  db: QueryExecutor,
  options: MigrationOptions,
): Promise<DryRunMigrationResult> {
  const ownerIssuer = assertValidIssuer(options.ownerIssuer);
  const ownerSubjectIds = assertOwnerScope(options);
  const beforeHash = await snapshotLegacyTable(db);
  const legacyRows = await fetchLegacyMemories(db, ownerSubjectIds);

  const skipped: MigrationSkipRecord[] = [];
  let eligibleRows = 0;
  let insertedRows = 0;
  let alreadyMigratedRows = 0;

  for (const row of legacyRows) {
    if (row.perspective !== "charmaine") {
      skipped.push({
        legacy_id: row.id,
        memory_key: row.memory_key,
        reason:
          `Skipped non-charmaine legacy perspective (${row.perspective}); refuse to claim as syzeline.`,
      });
      continue;
    }

    eligibleRows += 1;
    const inserted = await db.query<{ legacy_source_id: string }>(
      `insert into public.persona_memories (
         legacy_source_id,
         owner_issuer,
         owner_subject_id,
         persona_id,
         memory_key,
         shared_event_id,
         title,
         memory_text,
         period,
         school_year,
         event_year,
         category,
         people,
         tags,
         emotion,
         clarity,
         origin,
         canon_status,
         importance,
         details,
         created_at,
         updated_at
       ) values (
         $1, $2, $3, 'syzeline', $4, null,
         $5, $6, $7, $8, $9, $10, $11, $12,
         $13, $14, $15, $16, $17, $18::jsonb, $19, $19
       )
       on conflict (legacy_source_id) do nothing
       returning legacy_source_id`,
      [
        row.id,
        ownerIssuer,
        row.owner_id,
        row.memory_key,
        row.title,
        row.memory_text,
        row.period,
        row.school_year,
        row.event_year,
        row.category,
        row.people,
        row.tags,
        row.emotion,
        row.clarity,
        row.origin,
        row.canon_status,
        row.importance,
        JSON.stringify(row.details ?? {}),
        row.created_at,
      ],
    );

    if (inserted.rows.length === 1) {
      insertedRows += 1;
    } else {
      alreadyMigratedRows += 1;
    }
  }

  const afterHash = await snapshotLegacyTable(db);

  return {
    owner_issuer: ownerIssuer,
    target_persona_id: "syzeline",
    total_legacy_rows: legacyRows.length,
    eligible_rows: eligibleRows,
    inserted_rows: insertedRows,
    already_migrated_rows: alreadyMigratedRows,
    skipped,
    legacy_snapshot_before_sha256: beforeHash,
    legacy_snapshot_after_sha256: afterHash,
    legacy_immutable: beforeHash === afterHash,
  };
}

export async function verifyLosslessMigration(
  db: QueryExecutor,
  options: VerifyLosslessOptions,
): Promise<LosslessVerificationReport> {
  const ownerIssuer = assertValidIssuer(options.ownerIssuer);
  const ownerSubjectIds = assertOwnerScope(options);
  const redactSensitiveValues = options.redactSensitiveValues ?? true;
  const currentLegacyHash = await snapshotLegacyTable(db);
  const hasValidExpectedHash =
    typeof options.expectedLegacySnapshotSha256 === "string" &&
    SHA256_HEX_RE.test(options.expectedLegacySnapshotSha256);
  const legacyImmutable = hasValidExpectedHash &&
    currentLegacyHash === options.expectedLegacySnapshotSha256;

  const legacyRows = (await fetchLegacyMemories(db, ownerSubjectIds))
    .filter((row) => row.perspective === "charmaine");

  const targetRes = ownerSubjectIds && ownerSubjectIds.length > 0
    ? await db.query<PersonaMemoryRow>(
      `select memory_id, legacy_source_id, owner_issuer, owner_subject_id,
              persona_id, memory_key, shared_event_id, title, memory_text,
              period, school_year, event_year, category, people, tags,
              emotion, clarity, origin, canon_status, importance, details,
              created_at, updated_at
         from public.persona_memories
        where owner_issuer = $1
          and persona_id = 'syzeline'
          and legacy_source_id is not null
          and owner_subject_id = any($2::uuid[])
        order by legacy_source_id asc`,
      [ownerIssuer, ownerSubjectIds],
    )
    : await db.query<PersonaMemoryRow>(
      `select memory_id, legacy_source_id, owner_issuer, owner_subject_id,
              persona_id, memory_key, shared_event_id, title, memory_text,
              period, school_year, event_year, category, people, tags,
              emotion, clarity, origin, canon_status, importance, details,
              created_at, updated_at
         from public.persona_memories
        where owner_issuer = $1
          and persona_id = 'syzeline'
          and legacy_source_id is not null
        order by legacy_source_id asc`,
      [ownerIssuer],
    );

  const sourceById = new Map<string, LegacyMemoryRow>();
  for (const row of legacyRows) {
    sourceById.set(row.id, row);
  }

  const targetByLegacyId = new Map<string, PersonaMemoryRow>();
  for (const row of targetRes.rows) {
    if (row.legacy_source_id) {
      targetByLegacyId.set(row.legacy_source_id, row);
    }
  }

  const missingLegacyIds: string[] = [];
  const unexpectedTargetLegacyIds: string[] = [];
  const diffs: RowDiff[] = [];

  for (const [legacyId, src] of sourceById.entries()) {
    const tgt = targetByLegacyId.get(legacyId);
    if (!tgt) {
      missingLegacyIds.push(legacyId);
      continue;
    }

    const formatDiffValue = async (
      field: string,
      value: unknown,
    ): Promise<unknown> => {
      if (!redactSensitiveValues || !SENSITIVE_DIFF_FIELDS.has(field)) {
        return value;
      }
      const serialized = canonicalJson(value);
      const digest = (await sha256Hex(serialized)).slice(0, 12);
      return `[redacted len=${serialized.length} sha256=${digest}]`;
    };

    const pushDiff = async (
      field: string,
      expected: unknown,
      actual: unknown,
    ) => {
      diffs.push({
        legacy_id: src.id,
        memory_key: src.memory_key,
        field,
        expected: await formatDiffValue(field, expected),
        actual: await formatDiffValue(field, actual),
      });
    };

    if (tgt.legacy_source_id !== src.id) {
      await pushDiff("legacy_source_id", src.id, tgt.legacy_source_id);
    }
    if (tgt.owner_issuer !== ownerIssuer) {
      await pushDiff("owner_issuer", ownerIssuer, tgt.owner_issuer);
    }
    if (tgt.owner_subject_id !== src.owner_id) {
      await pushDiff("owner_subject_id", src.owner_id, tgt.owner_subject_id);
    }
    if (tgt.persona_id !== "syzeline") {
      await pushDiff("persona_id", "syzeline", tgt.persona_id);
    }
    if (tgt.memory_key !== src.memory_key) {
      await pushDiff("memory_key", src.memory_key, tgt.memory_key);
    }
    if (tgt.title !== src.title) {
      await pushDiff("title", src.title, tgt.title);
    }
    if (tgt.memory_text !== src.memory_text) {
      await pushDiff("memory_text", src.memory_text, tgt.memory_text);
    }
    if (tgt.period !== src.period) {
      await pushDiff("period", src.period, tgt.period);
    }
    if (tgt.school_year !== src.school_year) {
      await pushDiff("school_year", src.school_year, tgt.school_year);
    }
    if (tgt.event_year !== src.event_year) {
      await pushDiff("event_year", src.event_year, tgt.event_year);
    }
    if (tgt.category !== src.category) {
      await pushDiff("category", src.category, tgt.category);
    }
    if (canonicalJson(tgt.people) !== canonicalJson(src.people)) {
      await pushDiff("people", src.people, tgt.people);
    }
    if (canonicalJson(tgt.tags) !== canonicalJson(src.tags)) {
      await pushDiff("tags", src.tags, tgt.tags);
    }
    if (tgt.emotion !== src.emotion) {
      await pushDiff("emotion", src.emotion, tgt.emotion);
    }
    if (tgt.clarity !== src.clarity) {
      await pushDiff("clarity", src.clarity, tgt.clarity);
    }
    if (tgt.origin !== src.origin) {
      await pushDiff("origin", src.origin, tgt.origin);
    }
    if (tgt.canon_status !== src.canon_status) {
      await pushDiff("canon_status", src.canon_status, tgt.canon_status);
    }
    if (tgt.importance !== src.importance) {
      await pushDiff("importance", src.importance, tgt.importance);
    }
    if (canonicalJson(tgt.details ?? {}) !== canonicalJson(src.details ?? {})) {
      await pushDiff("details", src.details ?? {}, tgt.details ?? {});
    }
    if (
      normalizeTimestampMs(tgt.created_at) !==
        normalizeTimestampMs(src.created_at)
    ) {
      await pushDiff("created_at", src.created_at, tgt.created_at);
    }
  }

  for (const legacyId of targetByLegacyId.keys()) {
    if (!sourceById.has(legacyId)) {
      unexpectedTargetLegacyIds.push(legacyId);
    }
  }

  const passed = legacyImmutable &&
    missingLegacyIds.length === 0 &&
    unexpectedTargetLegacyIds.length === 0 &&
    diffs.length === 0;

  return {
    passed,
    owner_issuer: ownerIssuer,
    target_persona_id: "syzeline",
    eligible_source_count: sourceById.size,
    migrated_target_count: targetByLegacyId.size,
    missing_legacy_ids: missingLegacyIds,
    unexpected_target_legacy_ids: unexpectedTargetLegacyIds,
    diffs,
    legacy_immutable: legacyImmutable,
  };
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string =>
    typeof item === "string" && item.trim().length > 0
  );
}

function readNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function normalizeFactForDedup(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function buildDedupKey(
  anchor: SharedEventTemporalAnchor,
  factualCoreJoined: string,
): string {
  const timePart = anchor.occurred_on ??
    anchor.occurred_at ??
    (anchor.event_year !== null ? `year:${anchor.event_year}` : null) ??
    anchor.period ??
    anchor.school_year ??
    anchor.temporal_note ??
    "unknown";
  return `${anchor.temporal_precision}|${timePart}|${
    normalizeFactForDedup(factualCoreJoined)
  }`;
}

export function curateSharedEventCandidates(
  rows: LegacyMemoryRow[],
): SharedEventCurationReport {
  const candidatesByDedupKey = new Map<string, SharedEventCandidate>();
  const deduplicatedSources: DeduplicatedSourceRecord[] = [];
  const skipped: MigrationSkipRecord[] = [];

  for (const row of rows) {
    // Rule 1: Only Syzeline's legacy perspective ('charmaine') is evaluated.
    if (row.perspective !== "charmaine") {
      skipped.push({
        legacy_id: row.id,
        memory_key: row.memory_key,
        reason:
          `Private/skipped: perspective '${row.perspective}' is not 'charmaine'.`,
      });
      continue;
    }

    // Rule 2: Archived / AU rows stay private by default.
    if (row.canon_status === "archived" || row.canon_status === "au") {
      skipped.push({
        legacy_id: row.id,
        memory_key: row.memory_key,
        reason:
          `Private by default: canon_status '${row.canon_status}' is not eligible for shared_event curation.`,
      });
      continue;
    }

    const details = row.details ?? {};
    const memoryType = typeof details.memory_type === "string"
      ? details.memory_type
      : "event";
    if (memoryType !== "event") {
      skipped.push({
        legacy_id: row.id,
        memory_key: row.memory_key,
        reason:
          `Private by default: memory_type '${memoryType}' is not an 'event'.`,
      });
      continue;
    }

    // Rule 3: Only real shared experiences with explicit factual_core qualify.
    const continuityMode = typeof details.continuity_mode === "string"
      ? details.continuity_mode
      : null;
    if (continuityMode !== "shared_experience") {
      skipped.push({
        legacy_id: row.id,
        memory_key: row.memory_key,
        reason: `Private by default: continuity_mode '${
          continuityMode ?? "missing"
        }' is not 'shared_experience'.`,
      });
      continue;
    }

    const factualCoreItems = readStringArray(details.factual_core);
    if (factualCoreItems.length === 0) {
      skipped.push({
        legacy_id: row.id,
        memory_key: row.memory_key,
        reason:
          "Private by default: missing structured factual_core separable from private narrative.",
      });
      continue;
    }

    // Rule 4: `people` is only a hint, never proof of participation or consent.
    // Still, if no other participant hint exists at all, keep the row private.
    const nonSelfPeople = row.people.filter((p) => {
      const lowered = p.trim().toLowerCase();
      return lowered.length > 0 && lowered !== "syzeline" &&
        lowered !== "charmaine";
    });
    if (nonSelfPeople.length === 0) {
      skipped.push({
        legacy_id: row.id,
        memory_key: row.memory_key,
        reason:
          "Private by default: no other participant hint beyond Syzeline in people[].",
      });
      continue;
    }

    // Rule 5: Project only factual_core + temporal anchor + provenance;
    // never copy memory_text or emotion into shared_events.factual_core.
    const factualCoreText = factualCoreItems.join(" ");
    const temporalAnchor: SharedEventTemporalAnchor = {
      temporal_precision: typeof details.temporal_precision === "string"
        ? details.temporal_precision
        : "unknown",
      occurred_on: readNullableString(details.occurred_on),
      occurred_at: readNullableString(details.occurred_at),
      event_year: row.event_year,
      period: row.period,
      school_year: row.school_year,
      temporal_note: readNullableString(details.temporal_note),
      uncertain_fields: readStringArray(details.uncertain_fields),
    };

    const dedupKey = buildDedupKey(temporalAnchor, factualCoreText);
    const existing = candidatesByDedupKey.get(dedupKey);
    if (existing) {
      existing.source_legacy_ids.push(row.id);
      existing.source_memory_keys.push(row.memory_key);
      if (!existing.source_canon_statuses.includes(row.canon_status)) {
        existing.source_canon_statuses.push(row.canon_status);
      }
      existing.proposed_syzeline_perception.source_memory_keys.push(
        row.memory_key,
      );
      deduplicatedSources.push({
        legacy_id: row.id,
        memory_key: row.memory_key,
        merged_into_dedup_key: dedupKey,
        reason:
          "Deduplicated against existing shared_event candidate with identical temporal anchor and normalized factual_core.",
      });
      continue;
    }

    // Rule 6: Always draft proposal; no automatic cross-persona grants or POV sharing.
    candidatesByDedupKey.set(dedupKey, {
      dedup_key: dedupKey,
      source_legacy_ids: [row.id],
      source_memory_keys: [row.memory_key],
      source_canon_statuses: [row.canon_status],
      proposed_canon_status: "draft",
      factual_core: factualCoreText,
      temporal_anchor: temporalAnchor,
      people_hints: [...row.people],
      proposed_grant_personas: ["syzeline"],
      proposed_required_approvers: ["syzeline"],
      proposed_syzeline_perception: {
        owner_persona_id: "syzeline",
        share_by_default: false,
        source_memory_keys: [row.memory_key],
        note:
          "Retain memory_text, emotion, and subjective interpretation solely in Syzeline's private memory or separately shared POV.",
      },
      mapping_reason:
        "Eligible draft candidate: continuity_mode='shared_experience', structured factual_core present, and participant hint(s) available for human review. Requires explicit review before granting other personas or canonizing.",
    });
  }

  return {
    total_evaluated: rows.length,
    candidates: Array.from(candidatesByDedupKey.values()),
    deduplicated_sources: deduplicatedSources,
    skipped,
  };
}
