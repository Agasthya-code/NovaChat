import { model, Schema } from 'mongoose'

/** One document for the whole website. Its id is always "site". */
const siteSettingsSchema = new Schema({
  _id: String,
  signupsOpen: { type: Boolean, default: true },
  paused: { type: Boolean, default: false },
  announcement: { type: String, default: '', maxlength: 200 },
}, { versionKey: false, timestamps: { createdAt: false, updatedAt: true } })

export const SiteSettings = model('SiteSettings', siteSettingsSchema)
