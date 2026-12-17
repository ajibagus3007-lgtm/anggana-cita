import { computePayloadHash } from './crypto.mjs';

export class ApprovalError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Evaluates an approval decision (approve | reject) against PRD §6 rules:
 * - Owner must match
 * - Status must be 'pending' (one-time use)
 * - Not expired
 * - Recomputed payload_hash must match stored payload_hash
 */
export function evaluateApprovalDecision({ approval, actorId, decision, reason = null, now = new Date() }) {
  if (!approval || approval.ownerId !== actorId) {
    throw new ApprovalError(404, 'APPROVAL_NOT_FOUND', 'Approval request not found.');
  }
  if (!['approve', 'reject'].includes(decision)) {
    throw new ApprovalError(422, 'INVALID_DECISION', 'Decision must be approve or reject.');
  }
  if (approval.status !== 'pending') {
    throw new ApprovalError(409, 'APPROVAL_ALREADY_CONSUMED', `Approval is already in state '${approval.status}'.`);
  }
  if (approval.expiresAt && new Date(approval.expiresAt).getTime() <= now.getTime()) {
    throw new ApprovalError(410, 'APPROVAL_EXPIRED', 'Approval request has expired.');
  }

  const recomputedHash = computePayloadHash(approval.payload);
  if (recomputedHash !== approval.payloadHash) {
    throw new ApprovalError(409, 'PAYLOAD_HASH_MISMATCH', 'Approval payload changed; previous approval is invalid.');
  }

  const decidedAt = now.toISOString();
  const nextStatus = decision === 'approve' ? 'approved' : 'rejected';

  return {
    updatedApproval: {
      ...approval,
      status: nextStatus,
      decidedBy: actorId,
      decidedAt,
      rejectionReason: decision === 'reject' ? (reason ?? null) : null
    },
    result: {
      approvalId: approval.id,
      status: nextStatus,
      decidedAt
    }
  };
}
