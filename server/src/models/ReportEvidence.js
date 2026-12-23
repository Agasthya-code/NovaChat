import { model, Schema } from 'mongoose'

export const KEEP_EVIDENCE_DAYS = 90

/** The part of a chat that the reporter allowed Nova Sentinel to see. MongoDB deletes them after 90 days by itself. */
const reportEvidenceSchema = new Schema({
  _id: String, // the id of the report
  messages: [new Schema({
    fromReporter: { type: Boolean, required: true },
    content: { type: String, required: true, maxlength: 4000 },
    createdAt: { type: Date, required: true },
    /** True when NovaChat can prove that this exact message was sent. */
    verified: { type: Boolean, required: true },
  }, { _id: false })],
  expiresAt: { type: Date, default: () => new Date(Date.now() + KEEP_EVIDENCE_DAYS * 24 * 60 * 60 * 1000) },
}, { versionKey: false })
reportEvidenceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const ReportEvidence = model('ReportEvidence', reportEvidenceSchema)
