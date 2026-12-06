import type { FastifyInstance } from "fastify";

// Core-owned contract for the optional Alert module. Core never imports the
// module itself; it only depends on this shape, so deleting modules/alert
// leaves Core and the stored order/transaction data untouched.

export type AlertDonation = {
  eventId: string;
  sourceEventId: string;
  donatorName: string;
  message: string | null;
  amountMinor: number | null;
  currency: string | null;
  channel: string | null;
  occurredAt: string | null;
  receivedAt: string;
};

export type AlertModule = {
  notify(donation: AlertDonation): void;
  register(app: FastifyInstance): void;
  close(): void;
};
