import { model, Schema } from 'mongoose'

export const KEEP_WAITING_DAYS = 30

/**
 * A message that is still waiting to reach someone. It is deleted as soon as
 * everyone in `waitingFor` has saved it on their own device.
 */
const messageSchema = new Schema({
  _id: String,
  conversationId: { type: String, required: true },
  senderId: { type: String, required: true },
  content: { type: String, required: true, maxlength: 4000 },
  createdAt: { type: Date, required: true },
  waitingFor: { type: [String], required: true },
  expiresAt: { type: Date, default: () => new Date(Date.now() + KEEP_WAITING_DAYS * 24 * 60 * 60 * 1000) },
}, { versionKey: false })
messageSchema.index({ waitingFor: 1, createdAt: 1, _id: 1 })
messageSchema.index({ conversationId: 1 })
messageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }) // MongoDB deletes it after this time by itself

export const Message = model('Message', messageSchema)
