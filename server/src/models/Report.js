import { model, Schema } from 'mongoose'

const reportSchema = new Schema({
  _id: String,
  kind: { type: String, enum: ['user', 'bug'], required: true },
  reporterId: { type: String, ref: 'User', required: true },
  reportedUserId: { type: String, ref: 'User', default: null },
  reason: { type: String, required: true },
  details: { type: String, default: '' },
  status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open' },
}, { versionKey: false, timestamps: true })
reportSchema.index({ status: 1, createdAt: -1 })
reportSchema.index({ reporterId: 1, createdAt: -1 })

export const Report = model('Report', reportSchema)
