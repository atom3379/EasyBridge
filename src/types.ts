export type HashAlgorithm = "sha1" | "sha256";

export type IdentityNormalization = "none" | "trim" | "lowercase" | "lowercase-trim";

export type RawWebhook = Record<string, unknown>;

export type NormalizedDonation = {
  referenceNo: string | null;
  channel: string | null;
  donatorName: string;
  message: string;
  amountMinor: number;
  currency: string;
  occurredAt: string | null;
  receivedAt: string;
  raw: RawWebhook;
};

export type Classification = "SUPPORT" | "TOPUP_CANDIDATE" | "INVALID";

export type ClassificationResult = {
  classification: Classification;
  reason: string;
  nameLooksLikeHash: boolean;
  messageLooksLikeOrderId: boolean;
};

export type ProcessingStatus = "RECORDED" | "DUPLICATE" | "REJECTED";

export type WebhookEvent = {
  eventId: string;
  sourceEventId: string;
  referenceNo: string | null;
  channel: string | null;
  donatorName: string | null;
  message: string | null;
  amountMinor: number | null;
  currency: string | null;
  occurredAt: string | null;
  receivedAt: string;
  classification: Classification;
  classificationReason: string;
  processingStatus: ProcessingStatus;
  errorCode: string | null;
  payloadJson: string;
};

export type OrderStatus =
  | "PENDING"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERPAID"
  | "EXPIRED"
  | "CANCELLED";

export type TransactionStatus = "CONFIRMED" | "UNMATCHED" | "REJECTED";

export type Order = {
  orderId: string;
  identityHash: string;
  identityValue: string | null;
  productReference: string | null;
  totalAmountMinor: number;
  currency: string;
  status: OrderStatus;
  createdAt: string;
  expiresAt: string | null;
};

export type Transaction = {
  transactionId: string;
  orderId: string | null;
  amountMinor: number;
  currency: string;
  status: TransactionStatus;
  sourceEventId: string | null;
  receivedAt: string;
  processedAt: string | null;
};

export type OrderPaymentSummary = {
  totalAmountMinor: number;
  paidMinor: number;
  remainingMinor: number;
  overpaidMinor: number;
  currency: string;
  status: OrderStatus;
  transactionCount: number;
};
