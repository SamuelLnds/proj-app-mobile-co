// Schémas des commandes d'orientation (route /v1/sites/{id}/tracker-commands, objet `TrackerCommand`
// de la section 7.3, bonus #59).
import { z } from "zod";
import { TrackerCommandStatusSchema, TrackerModeSchema } from "../enums";
import { Iso8601UtcSchema } from "../primitives";

/** `POST /v1/sites/{id}/tracker-commands` : corps de la requête. */
export const CreateTrackerCommandRequestSchema = z.object({ mode: TrackerModeSchema });
export type CreateTrackerCommandRequest = z.infer<typeof CreateTrackerCommandRequestSchema>;

/**
 * Objet `TrackerCommand` renvoyé par l'API (nommé `TrackerCommandRecord` pour ne pas être confondu
 * avec le message MQTT `TrackerCommand`).
 */
export const TrackerCommandRecordSchema = z.object({
  id: z.uuid(),
  mode: TrackerModeSchema,
  status: TrackerCommandStatusSchema,
  author: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: Iso8601UtcSchema,
  respondedAt: Iso8601UtcSchema.nullable(),
});
export type TrackerCommandRecord = z.infer<typeof TrackerCommandRecordSchema>;
