// Requêtes sur les commandes d'orientation (bonus #59).
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import type { DeviceStatusValue, TrackerMode } from "@solar/contracts";
import type { Database } from "../../db/client";
import { devices, sites, trackerCommands, users } from "../../db/schema";

export type TrackerCommandRow = typeof trackerCommands.$inferSelect & { authorName: string };

export interface TrackerSiteRef {
  id: string;
  code: string;
}

export interface NewTrackerCommand {
  siteId: string;
  authorId: string;
  mode: TrackerMode;
}

export interface TrackerRepository {
  findSite: (siteId: string) => Promise<TrackerSiteRef | null>;
  findSiteByCode: (siteCode: string) => Promise<TrackerSiteRef | null>;
  findDeviceStatus: (siteId: string) => Promise<DeviceStatusValue | null>;
  insert: (command: NewTrackerCommand) => Promise<TrackerCommandRow>;
  /** Commande la plus récente du site : la commande « en vigueur ». */
  findLatest: (siteId: string) => Promise<TrackerCommandRow | null>;
  /**
   * Passe la commande à `applied` si elle est encore `sent` ou `no_response` ; renvoie false si elle
   * était déjà confirmée.
   */
  confirm: (id: string, respondedAt: Date) => Promise<boolean>;
  /** Passe en `no_response` les commandes `sent` créées avant `before` ; renvoie leur nombre. */
  markNoResponse: (before: Date) => Promise<number>;
}

export function createTrackerRepository({ db }: Database): TrackerRepository {
  async function latestWhere(condition: ReturnType<typeof eq>): Promise<TrackerCommandRow | null> {
    const [row] = await db
      .select({ command: trackerCommands, authorName: users.name })
      .from(trackerCommands)
      .innerJoin(users, eq(users.id, trackerCommands.authorId))
      .where(condition)
      .orderBy(desc(trackerCommands.createdAt))
      .limit(1);
    return row ? { ...row.command, authorName: row.authorName } : null;
  }

  async function findSiteWhere(condition: ReturnType<typeof eq>): Promise<TrackerSiteRef | null> {
    const [site] = await db.select({ id: sites.id, code: sites.code }).from(sites).where(condition);
    return site ?? null;
  }

  return {
    findSite: (siteId) => findSiteWhere(eq(sites.id, siteId)),
    findSiteByCode: (siteCode) => findSiteWhere(eq(sites.code, siteCode)),
    async findDeviceStatus(siteId) {
      const [device] = await db
        .select({ status: devices.status })
        .from(devices)
        .where(eq(devices.siteId, siteId));
      return device?.status ?? null;
    },
    async insert(command) {
      const [created] = await db
        .insert(trackerCommands)
        .values(command)
        .returning({ id: trackerCommands.id });
      const row = created ? await latestWhere(eq(trackerCommands.id, created.id)) : null;
      if (!row) throw new Error("Commande d'orientation introuvable après son insertion");
      return row;
    },
    findLatest: (siteId) => latestWhere(eq(trackerCommands.siteId, siteId)),
    async confirm(id, respondedAt) {
      const updated = await db
        .update(trackerCommands)
        .set({ status: "applied", respondedAt })
        .where(
          and(eq(trackerCommands.id, id), inArray(trackerCommands.status, ["sent", "no_response"])),
        )
        .returning({ id: trackerCommands.id });
      return updated.length > 0;
    },
    async markNoResponse(before) {
      const expired = await db
        .update(trackerCommands)
        .set({ status: "no_response" })
        .where(and(eq(trackerCommands.status, "sent"), lt(trackerCommands.createdAt, before)))
        .returning({ id: trackerCommands.id });
      return expired.length;
    },
  };
}
