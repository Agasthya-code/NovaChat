import { model, Schema } from 'mongoose'

const KEEP_DAYS = 90

/** How much one person used NovaChat on one day. Only numbers, never what they wrote or to whom. */
const usageSchema = new Schema({
  _id: String, // "<day>:<user id>"
  userId: { type: String, required: true, index: true },
  day: { type: String, required: true, index: true }, // such as 2026-12-23
  seconds: { type: Number, default: 0 },
  messages: { type: Number, default: 0 },
  expiresAt: { type: Date, default: () => new Date(Date.now() + KEEP_DAYS * 24 * 60 * 60 * 1000) },
}, { versionKey: false })
usageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const Usage = model('Usage', usageSchema)
