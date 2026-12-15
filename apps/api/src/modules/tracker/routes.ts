// Route des commandes d'orientation (bonus #59) : HTTP uniquement, la logique est dans le service.
import { ROUTES } from "@solar/contracts";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { Guards } from "../auth/plugin";
import type { TrackerService } from "./service";

export function trackerRoutes(app: FastifyInstance, service: TrackerService, guards: Guards) {
  const v1 = app.withTypeProvider<ZodTypeProvider>();

  v1.post(
    "/sites/:id/tracker-commands",
    {
      preHandler: guards.operator,
      schema: {
        params: ROUTES.createTrackerCommand.params,
        body: ROUTES.createTrackerCommand.body,
        response: { 202: ROUTES.createTrackerCommand.response },
      },
    },
    async (request, reply) => {
      const created = await service.create(request.params.id, request.user.sub, request.body);
      return reply.status(202).send(created);
    },
  );
}
