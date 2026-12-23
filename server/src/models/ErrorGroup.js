import { model, Schema } from 'mongoose'

const KEEP_SECONDS = 90 * 24 * 60 * 60

/** One bug. The same error from many people or many times is one document with a count. */
const errorGroupSchema = new Schema({
  _id: String, // made from the place and the text of the error
  source: { type: String, enum: ['browser', 'server'], required: true },
  message: { type: String, required: true },
  stack: { type: String, default: '' },
  /** What was running, such as "POST /api/reports" or the screen. */
  place: { type: String, default: '' },
  browser: { type: String, default: '' },
  version: { type: String, default: '' },
  count: { type: Number, default: 0 },
  status: { type: String, enum: ['open', 'fixed'], default: 'open' },
  /** True when it happened again after it was marked as fixed. */
  cameBack: { type: Boolean, default: false },
  firstSeenAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
}, { versionKey: false })
errorGroupSchema.index({ status: 1, lastSeenAt: -1 })
errorGroupSchema.index({ lastSeenAt: 1 }, { expireAfterSeconds: KEEP_SECONDS })

export const ErrorGroup = model('ErrorGroup', errorGroupSchema)
