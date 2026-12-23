import { model, Schema } from 'mongoose'

const userSchema = new Schema({
  _id: String,
  name: { type: String, required: true },
  username: { type: String, required: true, lowercase: true, unique: true },
  email: { type: String, required: true, lowercase: true, unique: true },
  passwordHash: { type: String, required: true },
  avatar: { type: String, required: true },
  bio: { type: String, default: '' },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  suspendedAt: { type: Date, default: null },
  tokenVersion: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now, index: true },
}, { versionKey: false })

export const User = model('User', userSchema)
