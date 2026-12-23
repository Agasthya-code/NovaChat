import { model, Schema } from 'mongoose'

// The two times drive the ticks. "Read up to 10:05" covers every message sent
// before 10:05, so ticks keep working after the messages themselves are deleted.
const memberSchema = new Schema({
  userId: { type: String, ref: 'User', required: true },
  deliveredUpTo: { type: Date, required: true },
  readUpTo: { type: Date, required: true },
}, { _id: false })

/**
 * One document for each pair of people. It starts as a chat request:
 *   pending  -> accepted   the other person said yes, so both can write
 *   pending  -> closed     declined, or taken back by the sender
 *   accepted -> closed     one of them ended the chat
 */
const conversationSchema = new Schema({
  _id: String,
  pairKey: { type: String, required: true, unique: true },
  members: { type: [memberSchema], required: true },
  status: { type: String, enum: ['pending', 'accepted', 'closed'], required: true },
  requestedBy: { type: String, required: true },
  /** Who declined or ended it. Only this person can ask again. Null means either can. */
  closedBy: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false })
conversationSchema.index({ 'members.userId': 1, status: 1 })

export const Conversation = model('Conversation', conversationSchema)
