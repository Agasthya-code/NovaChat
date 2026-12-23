import { model, Schema } from 'mongoose'

/** One line in the owner's activity log. No route can change or delete it. Never put a password in it. */
const adminActionSchema = new Schema({
  _id: String,
  action: { type: String, required: true },
  /** The username at that moment, so the line still makes sense after the account is renamed or deleted. */
  target: { type: String, default: '' },
  detail: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now, index: true },
}, { versionKey: false })

export const AdminAction = model('AdminAction', adminActionSchema)
